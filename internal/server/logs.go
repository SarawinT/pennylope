package server

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"sort"
	"strings"
	"sync"

	"pennylope/internal/store"
)

// logRing keeps the last lines written to the standard logger, for the
// Settings → Server log view.
type logRing struct {
	mu    sync.Mutex
	lines []string
	part  string
	max   int
}

func (l *logRing) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	text := l.part + string(p)
	parts := strings.Split(text, "\n")
	l.part = parts[len(parts)-1]
	for _, line := range parts[:len(parts)-1] {
		l.lines = append(l.lines, line)
	}
	if over := len(l.lines) - l.max; over > 0 {
		l.lines = append([]string(nil), l.lines[over:]...)
	}
	return len(p), nil
}

func (l *logRing) snapshot() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return append([]string(nil), l.lines...)
}

var logs = &logRing{max: 2000}
var captureOnce sync.Once

// captureLogs tees the standard logger into the ring buffer (once per process).
func captureLogs() {
	captureOnce.Do(func() { log.SetOutput(io.MultiWriter(log.Writer(), logs)) })
}

func (s *Server) serveLogs(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, 200, map[string]any{"lines": logs.snapshot()})
}

// clientLog records an error or note from a browser/phone app in the server log.
func (s *Server) clientLog(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Device  string `json:"device"`
		Message string `json:"message"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 8<<10)).Decode(&req); err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	log.Printf("app %s: %s", oneLine(req.Device, 40), oneLine(req.Message, 1000))
	w.WriteHeader(http.StatusNoContent)
}

func oneLine(s string, n int) string {
	s = strings.Join(strings.Fields(s), " ")
	if len(s) > n {
		s = s[:n] + "…"
	}
	return s
}

// describeChanges summarises a sync upload, e.g. "budgets: 1 new, transactions: 2 deleted".
func describeChanges(cs []store.Change) string {
	count := map[string]int{}
	for _, c := range cs {
		kind := "saved"
		if c.Deleted {
			kind = "deleted"
		}
		count[c.Table+" "+kind]++
	}
	var parts []string
	for k, n := range count {
		parts = append(parts, fmt.Sprintf("%s ×%d", k, n))
	}
	sort.Strings(parts)
	return strings.Join(parts, ", ")
}
