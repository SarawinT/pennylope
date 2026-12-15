package server

// Push notifications to phones: a budget alert when a category reaches 80% of
// its monthly budget, an evening reminder when nothing was logged that day, and
// a recap when a budgeting month (and, after its 12th month, a year) has ended.
// Each device that turns notifications on registers its push subscription
// here, with its own choices; they are kept in push.json in the data dir (not
// synced: they belong to this PC, which is the one sending).

import (
	"context"
	"crypto/ecdsa"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"pennylope/internal/push"
	"pennylope/internal/store"
)

const (
	budgetAlertPct  = 80
	defaultRemindAt = "23:00"
	recapHour       = 9 // the recap goes out from 09:00 on the new month's first day
	recapDays       = 5 // …and is skipped once the month is this many days old (the PC was off)
)

// Prefs are one device's notification choices.
type Prefs struct {
	Budget     bool   `json:"budget"`      // alert at 80% of a budget
	Reminder   bool   `json:"reminder"`    // remind to log when the day has nothing yet
	ReminderAt string `json:"reminder_at"` // HH:MM, PC local time
	Recap      *bool  `json:"recap"`       // recap a month (and year) when it ends; nil (older devices) means on
}

func (p Prefs) recap() bool { return p.Recap == nil || *p.Recap }

type pushSub struct {
	push.Subscription
	Prefs
	Device   string          `json:"device"`
	Sent     map[string]bool `json:"sent,omitempty"`     // budget alerts already sent: "YYYY-MM|budget id"
	Reminded string          `json:"reminded,omitempty"` // the last day (YYYY-MM-DD) the reminder was checked
	Recapped string          `json:"recapped,omitempty"` // the last month (YYYY-MM) whose recap was handled
}

type pushState struct {
	VAPID string     `json:"vapid"` // base64 DER EC private key
	Subs  []*pushSub `json:"subs"`
}

// notifier owns push.json and decides what to send.
type notifier struct {
	mu     sync.Mutex
	path   string
	st     pushState
	key    *ecdsa.PrivateKey
	store  *store.Store
	sendMu sync.Mutex // one check at a time
	now    func() time.Time
	send   func(ctx context.Context, sub push.Subscription, payload []byte, o push.Options) error
}

// message is the JSON the service worker shows (see web/src/sw/sw.ts).
type message struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	Tag   string `json:"tag"`
	URL   string `json:"url"`
}

func newNotifier(dir string, s *store.Store) (*notifier, error) {
	n := &notifier{path: filepath.Join(dir, "push.json"), store: s, now: time.Now}
	if b, err := os.ReadFile(n.path); err == nil {
		if err := json.Unmarshal(b, &n.st); err != nil {
			return nil, fmt.Errorf("%s: %w", n.path, err)
		}
	}
	if n.st.VAPID != "" {
		k, err := push.ParseKey(n.st.VAPID)
		if err != nil {
			return nil, fmt.Errorf("push key: %w", err)
		}
		n.key = k
	} else {
		k, err := push.NewKey()
		if err != nil {
			return nil, err
		}
		if n.st.VAPID, err = push.MarshalKey(k); err != nil {
			return nil, err
		}
		n.key = k
		if err := n.save(); err != nil {
			return nil, err
		}
	}
	subject := store.Env("PUSH_SUBJECT")
	if subject == "" {
		subject = "mailto:pennylope@example.com"
	}
	sender := &push.Sender{Key: n.key, Subject: subject}
	n.send = sender.Send
	return n, nil
}

// save writes push.json; call with mu held (or before the notifier is shared).
func (n *notifier) save() error {
	b, err := json.MarshalIndent(n.st, "", "  ")
	if err != nil {
		return err
	}
	tmp := n.path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, n.path)
}

func (n *notifier) find(endpoint string) *pushSub {
	for _, s := range n.st.Subs {
		if s.Endpoint == endpoint {
			return s
		}
	}
	return nil
}

func (n *notifier) remove(endpoint string) {
	subs := n.st.Subs[:0]
	for _, s := range n.st.Subs {
		if s.Endpoint != endpoint {
			subs = append(subs, s)
		}
	}
	n.st.Subs = subs
}

func validTime(t string) bool {
	h, m, ok := strings.Cut(t, ":")
	hh, e1 := strconv.Atoi(h)
	mm, e2 := strconv.Atoi(m)
	return ok && len(h) == 2 && len(m) == 2 && e1 == nil && e2 == nil && hh >= 0 && hh < 24 && mm >= 0 && mm < 60
}

// HTTP --------------------------------------------------------------------------

// pushKey answers GET /api/push with the key browsers subscribe with.
func (s *Server) pushKey(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, 200, map[string]string{"key": push.PublicKey(s.notify.key)})
}

// pushSubscribe answers POST /api/push {subscription, device, prefs?}: it registers the
// subscription (or updates it) and returns its prefs. Without prefs, a known subscription keeps
// its own and a new one gets the defaults.
func (s *Server) pushSubscribe(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Subscription push.Subscription `json:"subscription"`
		Device       string            `json:"device"`
		Prefs        *Prefs            `json:"prefs"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 16<<10)).Decode(&req); err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	if err := req.Subscription.Validate(); err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	if req.Prefs != nil && req.Prefs.ReminderAt != "" && !validTime(req.Prefs.ReminderAt) {
		writeJSON(w, 400, map[string]string{"error": "reminder time must be HH:MM"})
		return
	}
	n := s.notify
	n.mu.Lock()
	sub := n.find(req.Subscription.Endpoint)
	if sub == nil {
		sub = &pushSub{Prefs: Prefs{Budget: true, Reminder: true, ReminderAt: defaultRemindAt}}
		n.st.Subs = append(n.st.Subs, sub)
		log.Printf("push: %s turned on notifications", oneLine(req.Device, 40))
	}
	sub.Subscription, sub.Device = req.Subscription, req.Device
	if req.Prefs != nil {
		p := *req.Prefs
		if p.ReminderAt == "" {
			p.ReminderAt = sub.ReminderAt
		}
		if p.ReminderAt != sub.ReminderAt {
			sub.Reminded = "" // a new time today should still fire
		}
		sub.Prefs = p
	}
	if sub.ReminderAt == "" {
		sub.ReminderAt = defaultRemindAt
	}
	prefs := sub.Prefs
	err := n.save()
	n.mu.Unlock()
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": err.Error()})
		return
	}
	go n.check() // e.g. a budget already past 80% when alerts are turned on
	writeJSON(w, 200, map[string]any{"prefs": prefs})
}

func (s *Server) pushUnsubscribe(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Endpoint string `json:"endpoint"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 16<<10)).Decode(&req); err != nil {
		writeJSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	n := s.notify
	n.mu.Lock()
	n.remove(req.Endpoint)
	err := n.save()
	n.mu.Unlock()
	if err != nil {
		writeJSON(w, 500, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (n *notifier) deliver(ctx context.Context, sub push.Subscription, m message, o push.Options) error {
	b, _ := json.Marshal(m)
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	err := n.send(ctx, sub, b, o)
	if errors.Is(err, push.ErrGone) {
		n.mu.Lock()
		n.remove(sub.Endpoint)
		n.save()
		n.mu.Unlock()
		log.Printf("push: a device's subscription expired; removed it")
	}
	return err
}

// Scheduling ----------------------------------------------------------------------

// run checks after every data change and once a minute (for the reminder's time).
func (n *notifier) run(changes <-chan int64) {
	n.check()
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		select {
		case <-changes:
		case <-t.C:
		}
		n.check()
	}
}

type job struct {
	sub  push.Subscription
	msg  message
	opt  push.Options
	done func(*pushSub) // records that it went out
}

// check works out which notifications are due, sends them, and remembers what went out.
func (n *notifier) check() {
	n.sendMu.Lock()
	defer n.sendMu.Unlock()
	now := n.now()
	today := now.Format("2006-01-02")
	sd := n.store.MonthStartDay()
	month := store.PeriodOf(today, sd)
	prev := addMonth(month, -1)
	monthFrom, _, _ := store.PeriodRange(month, sd)
	recapOpen := today <= addDays(monthFrom, recapDays-1)

	n.mu.Lock()
	var wantBudget, wantReminder, wantRecap, skipRecap bool
	for _, s := range n.st.Subs {
		skipRecap = skipRecap || (s.Recapped != prev && (!recapOpen || !s.recap()))
		wantBudget = wantBudget || s.Budget
		wantReminder = wantReminder || (s.Reminder && s.Reminded != today && now.Format("15:04") >= s.ReminderAt)
		wantRecap = wantRecap || (s.recap() && s.Recapped != prev && recapOpen && now.Hour() >= recapHour)
	}
	n.mu.Unlock()
	if !wantBudget && !wantReminder && !wantRecap && !skipRecap {
		return
	}

	var uses []store.BudgetUse
	if wantBudget {
		var err error
		if _, _, uses, err = n.store.BudgetUsage(month); err != nil {
			log.Printf("push: budgets: %v", err)
			return
		}
	}
	logged := true
	if wantReminder {
		_, count, err := n.store.Transactions(store.TxFilter{From: today, To: today, Limit: 1})
		if err != nil {
			log.Printf("push: today's transactions: %v", err)
			return
		}
		logged = count > 0
	}
	var recaps []message
	if wantRecap {
		var err error
		if recaps, err = n.recapMessages(prev, sd); err != nil {
			log.Printf("push: recap: %v", err)
			return
		}
	}

	var jobs []job
	changed := false
	n.mu.Lock()
	for _, s := range n.st.Subs {
		if s.Sent == nil {
			s.Sent = map[string]bool{}
		}
		for k := range s.Sent { // last month's alerts
			if !strings.HasPrefix(k, month+"|") {
				delete(s.Sent, k)
				changed = true
			}
		}
		if s.Budget {
			for _, u := range uses {
				key := month + "|" + u.ID
				switch {
				case u.Amount <= 0:
				case u.Spent*100 < u.Amount*budgetAlertPct:
					if s.Sent[key] { // spending went back under (a correction): alert again next time
						delete(s.Sent, key)
						changed = true
					}
				case !s.Sent[key]:
					jobs = append(jobs, job{s.Subscription, budgetMessage(u), push.Options{TTL: 24 * time.Hour, Urgency: "normal"},
						func(p *pushSub) { p.Sent[key] = true }})
				}
			}
		}
		if s.Recapped != prev && (!recapOpen || !s.recap()) { // too late now (or not wanted): don't send it later
			s.Recapped = prev
			changed = true
		} else if s.Recapped != prev && now.Hour() >= recapHour {
			// each recap (the year's, the month's) is marked sent on its own; once none is left, the month is done
			pending := 0
			for _, m := range recaps {
				key := month + "|" + m.Tag
				if s.Sent[key] {
					continue
				}
				pending++
				jobs = append(jobs, job{s.Subscription, m, push.Options{TTL: 72 * time.Hour, Urgency: "low", Topic: m.Tag},
					func(p *pushSub) { p.Sent[key] = true }})
			}
			if pending == 0 {
				s.Recapped = prev
				changed = true
			}
		}
		if s.Reminder && s.Reminded != today && now.Format("15:04") >= s.ReminderAt {
			if logged {
				s.Reminded = today
				changed = true
			} else {
				jobs = append(jobs, job{s.Subscription, reminderMessage(), push.Options{TTL: 2 * time.Hour, Urgency: "normal", Topic: "log-reminder"},
					func(p *pushSub) { p.Reminded = today }})
			}
		}
	}
	if changed {
		n.save()
	}
	n.mu.Unlock()

	for _, j := range jobs {
		err := n.deliver(context.Background(), j.sub, j.msg, j.opt)
		if err != nil {
			if !errors.Is(err, push.ErrGone) {
				log.Printf("push: %q: %v", j.msg.Title, err)
			}
			continue
		}
		log.Printf("push: sent %q", j.msg.Title)
		n.mu.Lock()
		if s := n.find(j.sub.Endpoint); s != nil {
			j.done(s)
			n.save()
		}
		n.mu.Unlock()
	}
}

func budgetMessage(u store.BudgetUse) message {
	name := u.Category
	if name == "" {
		name = "A category"
	}
	pct := u.Spent * 100 / u.Amount
	m := message{Tag: "budget-" + u.ID, URL: "/#/budgets"}
	if u.Spent > u.Amount {
		m.Title = fmt.Sprintf("%s is over budget", name)
		m.Body = fmt.Sprintf("%s of %s spent this month, %s over.", money(u.Spent, u.Currency), money(u.Amount, u.Currency), money(u.Spent-u.Amount, u.Currency))
	} else {
		m.Title = fmt.Sprintf("%s is at %d%% of its budget", name, pct)
		m.Body = fmt.Sprintf("%s of %s spent this month, %s left.", money(u.Spent, u.Currency), money(u.Amount, u.Currency), money(u.Amount-u.Spent, u.Currency))
	}
	return m
}

// recapMessages sums up the month that ended (prev) and, when it was a year's last month, that year, for the
// everyday account used most in it. None when nothing was logged.
func (n *notifier) recapMessages(prev string, sd int) ([]message, error) {
	var out []message
	if strings.HasSuffix(prev, "-12") {
		y := prev[:4]
		from, _, _ := store.PeriodRange(y+"-01", sd)
		_, to, _ := store.PeriodRange(prev, sd)
		py := strconv.Itoa(atoi(y) - 1)
		pfrom, _, _ := store.PeriodRange(py+"-01", sd)
		_, pto, _ := store.PeriodRange(py+"-12", sd)
		m, err := n.recap(from, to, pfrom, pto, py)
		if err != nil {
			return nil, err
		}
		if m != nil {
			m.Title, m.Tag, m.URL = y+" in review 🎉", "recap-"+y, "/#/reports?year="+y
			out = append(out, *m)
		}
	}
	from, to, _ := store.PeriodRange(prev, sd)
	before := addMonth(prev, -1)
	pfrom, pto, _ := store.PeriodRange(before, sd)
	m, err := n.recap(from, to, pfrom, pto, monthName(before))
	if err != nil {
		return nil, err
	}
	if m != nil {
		m.Title, m.Tag, m.URL = monthName(prev)+" in review 📊", "recap-"+prev, "/#/reports?month="+prev
		out = append(out, *m)
	}
	return out, nil
}

// recap is the body for [from, to] against [pfrom, pto] (called `than`), or nil when nothing was logged.
func (n *notifier) recap(from, to, pfrom, pto, than string) (*message, error) {
	accs, err := n.store.Accounts()
	if err != nil {
		return nil, err
	}
	total := func(id, from, to string) (store.SummaryRow, error) {
		rows, err := n.store.Summary(store.TxFilter{From: from, To: to, AccountIDs: []string{id}}, "all")
		if err != nil || len(rows) == 0 {
			return store.SummaryRow{}, err
		}
		return rows[0], nil
	}
	var acc store.Account
	var cur store.SummaryRow
	for _, a := range accs {
		if a.Archived || a.Type == store.AccountStock {
			continue
		}
		r, err := total(a.ID, from, to)
		if err != nil {
			return nil, err
		}
		if r.Count > cur.Count {
			acc, cur = a, r
		}
	}
	if cur.Count == 0 {
		return nil, nil
	}
	old, err := total(acc.ID, pfrom, pto)
	if err != nil {
		return nil, err
	}
	spent, earned, net := -cur.Expense, cur.Income, cur.Income+cur.Expense
	vs := ""
	if was := -old.Expense; was > 0 {
		pct := (spent - was) * 100 / was
		switch {
		case pct > 0:
			vs = fmt.Sprintf(" (▲%d%% vs %s)", pct, than)
		case pct < 0:
			vs = fmt.Sprintf(" (▼%d%% vs %s)", -pct, than)
		default:
			vs = " (same as " + than + ")"
		}
	}
	kept := "kept " + money(net, acc.Currency)
	if net < 0 {
		kept = money(-net, acc.Currency) + " more than came in"
	}
	return &message{Body: fmt.Sprintf("%s: spent %s%s, earned %s, %s.", acc.Name, money(spent, acc.Currency), vs, money(earned, acc.Currency), kept)}, nil
}

func addMonth(month string, n int) string {
	t, err := time.Parse("2006-01", month)
	if err != nil {
		return month
	}
	return t.AddDate(0, n, 0).Format("2006-01")
}

func addDays(date string, n int) string {
	t, err := time.Parse("2006-01-02", date)
	if err != nil {
		return date
	}
	return t.AddDate(0, 0, n).Format("2006-01-02")
}

// monthName is "November 2026" for "2026-11".
func monthName(month string) string {
	t, err := time.Parse("2006-01", month)
	if err != nil {
		return month
	}
	return t.Format("January 2006")
}

func atoi(s string) int { v, _ := strconv.Atoi(s); return v }

func reminderMessage() message {
	return message{Title: "Nothing logged today", Body: "Got a minute? Add today's spending before you forget. 🪙", Tag: "log-reminder", URL: "/#/?quick"}
}

// money formats minor units: ฿1,234 or $12.50.
func money(minor int64, currency string) string {
	sign := ""
	if minor < 0 {
		sign, minor = "-", -minor
	}
	whole, cents := minor/100, minor%100
	s := strconv.FormatInt(whole, 10)
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + "," + s[i:]
	}
	if cents != 0 {
		s += fmt.Sprintf(".%02d", cents)
	}
	switch currency {
	case "THB", "":
		return sign + "฿" + s
	case "USD":
		return sign + "$" + s
	case "EUR":
		return sign + "€" + s
	default:
		return sign + s + " " + currency
	}
}
