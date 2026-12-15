// Package server serves the web app, the sync endpoint, the REST tool API
// and the MCP endpoint over HTTP (loopback) and HTTPS (LAN).
package server

import (
	"compress/gzip"
	"crypto/subtle"
	"crypto/tls"
	"encoding/base64"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	qrcode "github.com/skip2/go-qrcode"

	"pennylope/internal/importer"
	"pennylope/internal/mcp"
	"pennylope/internal/quotes"
	"pennylope/internal/store"
	"pennylope/internal/tools"
)

type Config struct {
	Dir       string // data dir (db, token, CA)
	HTTPAddr  string // e.g. :8080
	HTTPSAddr string // e.g. :8443 ("" disables)
	Version   string
	Static    fs.FS
}

type Server struct {
	cfg    Config
	store  *store.Store
	token  string
	caPEM  []byte
	events *broker[int64]  // "data changed" pings
	shows  *broker[string] // pages for the desktop window to show
	quotes *quotes.Fetcher // market prices, looked up when a page asks
	notify *notifier       // push notifications to phones
}

// LoadToken returns the access token, creating it on first use.
func LoadToken(dir string) (string, error) {
	p := filepath.Join(dir, "token")
	if b, err := os.ReadFile(p); err == nil && len(strings.TrimSpace(string(b))) > 0 {
		return strings.TrimSpace(string(b)), nil
	}
	t := store.NewID()[:24]
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	return t, os.WriteFile(p, []byte(t+"\n"), 0o600)
}

func New(cfg Config, s *store.Store) (*Server, error) {
	tok, err := LoadToken(cfg.Dir)
	if err != nil {
		return nil, err
	}
	n, err := newNotifier(cfg.Dir, s)
	if err != nil {
		return nil, err
	}
	return &Server{cfg: cfg, store: s, token: tok, events: newBroker[int64](), shows: newBroker[string](), quotes: quotes.New(), notify: n}, nil
}

// Run starts the listeners and blocks.
func (s *Server) Run() error {
	errc, err := s.Start()
	if err != nil {
		return err
	}
	return <-errc
}

// Start binds the listeners (so port conflicts are reported right away),
// serves in the background, and returns a channel that receives the first
// serving error.
func (s *Server) Start() (<-chan error, error) {
	captureLogs()
	ca, caKey, caPEM, err := loadOrCreateCA(s.cfg.Dir)
	if err != nil {
		return nil, fmt.Errorf("CA: %w", err)
	}
	s.caPEM = caPEM
	leaf, err := leafCert(ca, caKey)
	if err != nil {
		return nil, fmt.Errorf("cert: %w", err)
	}
	httpLn, err := net.Listen("tcp", s.cfg.HTTPAddr)
	if err != nil {
		return nil, err
	}
	var httpsLn net.Listener
	if s.cfg.HTTPSAddr != "" {
		if httpsLn, err = net.Listen("tcp", s.cfg.HTTPSAddr); err != nil {
			httpLn.Close()
			return nil, err
		}
	}
	go s.watchChanges()
	go s.notify.run(s.events.subscribe())

	app := s.routes()
	errc := make(chan error, 2)
	go func() {
		srv := &http.Server{Handler: s.httpHandler(app), ReadHeaderTimeout: 10 * time.Second}
		errc <- srv.Serve(httpLn)
	}()
	if httpsLn != nil {
		go func() {
			srv := &http.Server{Handler: app, ReadHeaderTimeout: 10 * time.Second,
				TLSConfig: &tls.Config{Certificates: []tls.Certificate{leaf}, MinVersion: tls.VersionTLS12}}
			errc <- srv.ServeTLS(httpsLn, "", "")
		}()
	}
	log.Printf("pennylope %s  data: %s", s.cfg.Version, s.cfg.Dir)
	log.Printf("PC:    %s", s.LocalURL())
	for _, ip := range sortedIPs() {
		log.Printf("Phone: https://%s%s   (first-time setup: http://%s%s/setup)", ip, portOf(s.cfg.HTTPSAddr), ip, portOf(s.cfg.HTTPAddr))
	}
	return errc, nil
}

// LocalURL is the address the PC itself uses to open the app.
func (s *Server) LocalURL() string { return "http://127.0.0.1" + portOf(s.cfg.HTTPAddr) + "/" }

func portOf(addr string) string {
	if i := strings.LastIndex(addr, ":"); i >= 0 {
		return addr[i:]
	}
	return addr
}

// sortedIPs puts typical home-LAN ranges first.
func sortedIPs() []string {
	ips := privateIPv4s()
	rank := func(ip string) int {
		switch {
		case strings.HasPrefix(ip, "192.168."):
			return 0
		case strings.HasPrefix(ip, "10."):
			return 1
		default:
			return 2
		}
	}
	sort.SliceStable(ips, func(i, j int) bool { return rank(ips[i]) < rank(ips[j]) })
	return ips
}

func isLoopback(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return false
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// httpHandler: loopback gets the full app over plain HTTP; LAN clients only
// get the CA certificate and are redirected to HTTPS for everything else.
func (s *Server) httpHandler(app http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isLoopback(r) {
			app.ServeHTTP(w, r)
			return
		}
		switch r.URL.Path {
		case "/ca.crt":
			s.serveCA(w, r)
			return
		case "/setup":
			s.serveSetup(w, r)
			return
		}
		host := r.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		http.Redirect(w, r, "https://"+host+portOf(s.cfg.HTTPSAddr)+r.URL.RequestURI(), http.StatusFound)
	})
}

func (s *Server) serveCA(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/x-x509-ca-cert")
	w.Header().Set("Content-Disposition", `attachment; filename="pennylope-ca.crt"`)
	w.Write(s.caPEM)
}

func (s *Server) authed(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if isLoopback(r) {
			h(w, r)
			return
		}
		got := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if got == "" {
			got = r.URL.Query().Get("token") // EventSource cannot set headers
		}
		if subtle.ConstantTimeCompare([]byte(got), []byte(s.token)) != 1 {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized: pair this device first"})
			return
		}
		h(w, r)
	}
}

func (s *Server) localOnly(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !isLoopback(r) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "only available on the PC itself"})
			return
		}
		h(w, r)
	}
}

func (s *Server) routes() http.Handler {
	mux := http.NewServeMux()
	static := http.FileServerFS(s.cfg.Static)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		if r.URL.Path == "/sw.js" {
			w.Header().Set("Service-Worker-Allowed", "/")
		}
		static.ServeHTTP(w, r)
	})
	mux.HandleFunc("GET /ca.crt", s.serveCA)
	mux.HandleFunc("GET /setup", s.serveSetup)
	mux.HandleFunc("GET /api/info", s.authed(s.info))
	mux.HandleFunc("GET /api/quotes", s.authed(s.serveQuotes))
	mux.HandleFunc("POST /api/sync", s.authed(s.sync))
	mux.HandleFunc("GET /api/logs", s.authed(s.serveLogs))
	mux.HandleFunc("POST /api/clientlog", s.authed(s.clientLog))
	mux.HandleFunc("GET /api/events", s.authed(s.sse))
	mux.HandleFunc("POST /api/import", s.authed(s.importCSV))
	mux.HandleFunc("GET /api/export.csv", s.authed(s.exportCSV))
	mux.HandleFunc("GET /api/tools", s.authed(s.listTools))
	mux.HandleFunc("POST /api/tools/{name}", s.authed(s.callTool))
	mux.HandleFunc("GET /api/pair", s.localOnly(s.pair))
	mux.HandleFunc("GET /api/push", s.authed(s.pushKey))
	mux.HandleFunc("POST /api/push", s.authed(s.pushSubscribe))
	mux.HandleFunc("POST /api/push/remove", s.authed(s.pushUnsubscribe))
	m := &mcp.Server{Store: s.store, Version: s.cfg.Version}
	mux.HandleFunc("/mcp", s.authed(m.ServeHTTP))
	return securityHeaders(mux)
}

func securityHeaders(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		h.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	enc.Encode(v)
}

func writeGzipJSON(w http.ResponseWriter, r *http.Request, v any) {
	if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		writeJSON(w, 200, v)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Encoding", "gzip")
	gz := gzip.NewWriter(w)
	json.NewEncoder(gz).Encode(v)
	gz.Close()
}

func (s *Server) info(w http.ResponseWriter, r *http.Request) {
	info := map[string]any{"device": s.store.Device, "version": s.cfg.Version, "time": time.Now().UnixMilli(), "local": isLoopback(r)}
	if isLoopback(r) {
		if exe, err := os.Executable(); err == nil {
			info["bin"] = exe
		}
	}
	writeJSON(w, 200, info)
}

// serveQuotes answers GET /api/quotes?symbols=AMD,NVDA[&fresh=1] with the latest market prices
// ({quotes: {AMD: {...}}, missing: {XYZ: "unknown symbol"}}). fresh skips the minute-long cache.
func (s *Server) serveQuotes(w http.ResponseWriter, r *http.Request) {
	syms := strings.Split(r.URL.Query().Get("symbols"), ",")
	if len(syms) > quotes.Max {
		writeJSON(w, 400, map[string]string{"error": fmt.Sprintf("at most %d symbols", quotes.Max)})
		return
	}
	got, missing := s.quotes.Get(r.Context(), syms, r.URL.Query().Get("fresh") == "1")
	writeJSON(w, 200, map[string]any{"quotes": got, "missing": missing, "time": time.Now().UnixMilli()})
}

type syncReq struct {
	Device  string         `json:"device"`
	Since   int64          `json:"since"`
	Changes []store.Change `json:"changes"`
}

func (s *Server) sync(w http.ResponseWriter, r *http.Request) {
	var req syncReq
	dec := json.NewDecoder(io.LimitReader(r.Body, 64<<20))
	dec.UseNumber()
	if err := dec.Decode(&req); err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	accepted, err := s.store.Apply(req.Changes)
	if err != nil {
		log.Printf("sync: %s sent %d change(s) (%s): rejected: %v", oneLine(req.Device, 40), len(req.Changes), describeChanges(req.Changes), err)
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	if len(req.Changes) > 0 {
		skipped := ""
		if accepted < len(req.Changes) {
			skipped = fmt.Sprintf(" (%d skipped: the PC already had a newer version)", len(req.Changes)-accepted)
		}
		log.Printf("sync: %s sent %s; %d applied%s", oneLine(req.Device, 40), describeChanges(req.Changes), accepted, skipped)
	}
	changes, cursor, err := s.store.ChangesSince(req.Since)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": err.Error()})
		return
	}
	if changes == nil {
		changes = []store.Change{}
	}
	writeGzipJSON(w, r, map[string]any{"accepted": accepted, "changes": changes, "cursor": cursor, "hub": s.store.Device, "time": time.Now().UnixMilli()})
}

func (s *Server) importCSV(w http.ResponseWriter, r *http.Request) {
	var src io.Reader = io.LimitReader(r.Body, 50<<20)
	if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/") {
		f, _, err := r.FormFile("file")
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		defer f.Close()
		src = f
	}
	rows, err := importer.Parse(src)
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	res, err := importer.Import(s.store, rows)
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, 200, res)
}

func (s *Server) exportCSV(w http.ResponseWriter, r *http.Request) {
	txs, _, err := s.store.Transactions(store.TxFilter{Limit: 1 << 30})
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="pennylope-%s.csv"`, time.Now().Format("2006-01-02")))
	w.Write([]byte("\ufeff"))
	cw := csv.NewWriter(w)
	cw.Write([]string{"ID", "Date", "Amount", "Currency", "Account", "Category", "Note", "Exclude Report"})
	for _, t := range txs {
		if t.TransferID != "" {
			t.Category = "Transfer"
		}
		cw.Write([]string{t.ID, t.Date, strconv.FormatFloat(float64(t.Amount)/100, 'f', 2, 64), t.Currency, t.Account, t.Category, t.Note, strconv.FormatBool(t.ExcludeReport)})
	}
	cw.Flush()
}

func (s *Server) listTools(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, 200, tools.All())
}

func (s *Server) callTool(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(io.LimitReader(r.Body, 8<<20))
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	out, err := tools.Call(s.store, r.PathValue("name"), body)
	if err != nil {
		log.Printf("tool %s failed: %v", r.PathValue("name"), err)
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, 200, out)
}

// pair returns phone pairing links (with the token in the URL fragment) and QR codes.
func (s *Server) pair(w http.ResponseWriter, _ *http.Request) {
	type link struct {
		URL   string `json:"url"`
		QR    string `json:"qr"`
		CAURL string `json:"ca_url"`
		CAQR  string `json:"ca_qr"`
	}
	qr := func(u string) string {
		png, err := qrcode.Encode(u, qrcode.Medium, 320)
		if err != nil {
			return ""
		}
		return "data:image/png;base64," + base64.StdEncoding.EncodeToString(png)
	}
	var links []link
	for _, ip := range sortedIPs() {
		u := "https://" + ip + portOf(s.cfg.HTTPSAddr) + "/#pair=" + s.token
		ca := "http://" + ip + portOf(s.cfg.HTTPAddr) + "/setup"
		links = append(links, link{u, qr(u), ca, qr(ca)})
	}
	writeJSON(w, 200, map[string]any{"token": s.token, "links": links})
}

// Change notifications ----------------------------------------------------------

// broker fans out messages to connected browsers (SSE): "data changed" pings, and requests to show a page.
type broker[T any] struct {
	mu   sync.Mutex
	subs map[chan T]struct{}
}

func newBroker[T any]() *broker[T] { return &broker[T]{subs: map[chan T]struct{}{}} }

func (b *broker[T]) subscribe() chan T {
	c := make(chan T, 1)
	b.mu.Lock()
	b.subs[c] = struct{}{}
	b.mu.Unlock()
	return c
}

func (b *broker[T]) unsubscribe(c chan T) {
	b.mu.Lock()
	delete(b.subs, c)
	b.mu.Unlock()
}

// Show asks the open desktop app window to switch to a page (a hash route such as "#/settings"). Only
// a page served on this computer's loopback address follows it, so phones stay where they are.
func (s *Server) Show(route string) { s.shows.publish(route) }

func (b *broker[T]) publish(seq T) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for c := range b.subs {
		select {
		case c <- seq:
		default:
		}
	}
}

// watchChanges polls the change counter, so writes from any process (the web
// app, MCP over stdio, the CLI importer) reach open browsers within seconds.
func (s *Server) watchChanges() {
	last := int64(-1)
	for range time.Tick(2 * time.Second) {
		v, err := s.store.Meta("seq")
		if err != nil {
			continue
		}
		n, _ := strconv.ParseInt(v, 10, 64)
		if n != last {
			if last >= 0 {
				s.events.publish(n)
			}
			last = n
		}
	}
}

func (s *Server) sse(w http.ResponseWriter, r *http.Request) {
	fl, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", 500)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	c, show := s.events.subscribe(), s.shows.subscribe()
	defer s.events.unsubscribe(c)
	defer s.shows.unsubscribe(show)
	fmt.Fprint(w, "retry: 5000\n\n")
	fl.Flush()
	ping := time.NewTicker(25 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case seq := <-c:
			fmt.Fprintf(w, "event: change\ndata: %d\n\n", seq)
			fl.Flush()
		case route := <-show:
			fmt.Fprintf(w, "event: show\ndata: %s\n\n", route)
			fl.Flush()
		case <-ping.C:
			fmt.Fprint(w, ": ping\n\n")
			fl.Flush()
		}
	}
}
