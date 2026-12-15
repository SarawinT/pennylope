package server

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"
	"time"

	"pennylope/internal/push"
	"pennylope/internal/store"
)

type sent struct{ msgs []message }

func testNotifier(t *testing.T, now *time.Time) (*notifier, *store.Store, *sent) {
	t.Helper()
	dir := t.TempDir()
	s, err := store.Open(filepath.Join(dir, "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	n, err := newNotifier(dir, s)
	if err != nil {
		t.Fatal(err)
	}
	out := &sent{}
	n.now = func() time.Time { return *now }
	n.send = func(_ context.Context, _ push.Subscription, b []byte, _ push.Options) error {
		var m message
		json.Unmarshal(b, &m)
		out.msgs = append(out.msgs, m)
		return nil
	}
	sub := &pushSub{Prefs: Prefs{Budget: true, Reminder: true, ReminderAt: "23:00"}}
	sub.Endpoint = "https://push.example/1"
	n.st.Subs = []*pushSub{sub}
	return n, s, out
}

func put(t *testing.T, s *store.Store, table, id string, d map[string]any) {
	t.Helper()
	if _, err := s.Put(table, id, d, false); err != nil {
		t.Fatal(err)
	}
}

func TestBudgetAlertAt80(t *testing.T) {
	now := time.Date(2026, 12, 14, 12, 0, 0, 0, time.Local)
	n, s, out := testNotifier(t, &now)
	put(t, s, "accounts", "a", store.Account{Name: "Cash", Currency: "THB", Type: "saving"}.Data())
	put(t, s, "categories", "food", store.Category{Name: "Food", Type: "expense", AccountID: "a"}.Data())
	put(t, s, "budgets", "b", store.Budget{CategoryID: "food", Amount: 500000}.Data()) // ฿5,000
	put(t, s, "transactions", "t1", store.Transaction{Date: "2026-12-10", Amount: -390000, AccountID: "a", CategoryID: "food"}.Data())

	n.check()
	if len(out.msgs) != 0 {
		t.Fatalf("78%%: want nothing, got %v", out.msgs)
	}
	put(t, s, "transactions", "t2", store.Transaction{Date: "2026-12-11", Amount: -30000, AccountID: "a", CategoryID: "food"}.Data())
	n.check()
	if len(out.msgs) != 1 || out.msgs[0].Title != "Food is at 84% of its budget" || out.msgs[0].Body != "฿4,200 of ฿5,000 spent this month, ฿800 left." {
		t.Fatalf("84%%: %+v", out.msgs)
	}
	n.check()
	put(t, s, "transactions", "t3", store.Transaction{Date: "2026-12-12", Amount: -10000, AccountID: "a", CategoryID: "food"}.Data())
	n.check()
	if len(out.msgs) != 1 {
		t.Fatalf("alert repeated: %+v", out.msgs)
	}
	// A correction brings it back under 80%: the next crossing alerts again.
	s.Put("transactions", "t1", nil, true) // ฿400 left: 8%
	n.check()
	put(t, s, "transactions", "t4", store.Transaction{Date: "2026-12-13", Amount: -500000, AccountID: "a", CategoryID: "food"}.Data())
	n.check()
	if len(out.msgs) != 2 || out.msgs[1].Title != "Food is over budget" {
		t.Fatalf("over: %+v", out.msgs)
	}
	// It is remembered across restarts.
	n2, err := newNotifier(filepath.Dir(n.path), s)
	if err != nil || !n2.st.Subs[0].Sent["2026-12|b"] || n2.st.VAPID != n.st.VAPID {
		t.Fatalf("not saved: %+v %v", n2.st, err)
	}
}

func TestLogReminder(t *testing.T) {
	now := time.Date(2026, 12, 14, 22, 59, 0, 0, time.Local)
	n, s, out := testNotifier(t, &now)
	n.check()
	if len(out.msgs) != 0 {
		t.Fatal("before 23:00")
	}
	now = now.Add(time.Minute)
	n.check()
	n.check()
	if len(out.msgs) != 1 || out.msgs[0].Tag != "log-reminder" {
		t.Fatalf("23:00: %+v", out.msgs)
	}
	// Next day, something was logged: no reminder.
	now = now.Add(24 * time.Hour)
	put(t, s, "accounts", "a", store.Account{Name: "Cash", Currency: "THB"}.Data())
	put(t, s, "transactions", "t", store.Transaction{Date: "2026-12-15", Amount: -100, AccountID: "a"}.Data())
	n.check()
	if len(out.msgs) != 1 {
		t.Fatalf("logged day: %+v", out.msgs)
	}
}

func TestMoney(t *testing.T) {
	for in, want := range map[int64]string{0: "฿0", 123456789: "฿1,234,567.89", 100000: "฿1,000", -5050: "-฿50.50"} {
		if got := money(in, "THB"); got != want {
			t.Errorf("%d: %s, want %s", in, got, want)
		}
	}
	if money(1250, "USD") != "$12.50" {
		t.Error("usd")
	}
}

func TestRecap(t *testing.T) {
	now := time.Date(2027, 1, 1, 8, 30, 0, 0, time.Local)
	n, s, out := testNotifier(t, &now)
	n.st.Subs[0].Budget, n.st.Subs[0].Reminder = false, false
	put(t, s, "accounts", "a", store.Account{Name: "Cash", Currency: "THB", Type: "saving"}.Data())
	put(t, s, "accounts", "p", store.Account{Name: "Port", Currency: "USD", Type: "stock"}.Data())
	put(t, s, "transactions", "nov", store.Transaction{Date: "2026-11-10", Amount: -200000, AccountID: "a"}.Data())
	put(t, s, "transactions", "dec", store.Transaction{Date: "2026-12-10", Amount: -300000, AccountID: "a"}.Data())
	put(t, s, "transactions", "pay", store.Transaction{Date: "2026-12-01", Amount: 1000000, AccountID: "a"}.Data())
	put(t, s, "transactions", "buy", store.Transaction{Date: "2026-12-02", Amount: -50000, AccountID: "p"}.Data()) // a stock account: left out

	n.check()
	if len(out.msgs) != 0 {
		t.Fatalf("before 09:00: %+v", out.msgs)
	}
	now = now.Add(time.Hour)
	n.check()
	n.check()
	if len(out.msgs) != 2 {
		t.Fatalf("want the year and month recaps once, got %+v", out.msgs)
	}
	y, m := out.msgs[0], out.msgs[1]
	if y.Title != "2026 in review 🎉" || y.URL != "/#/reports?year=2026" || y.Body != "Cash: spent ฿5,000, earned ฿10,000, kept ฿5,000." {
		t.Errorf("year: %+v", y)
	}
	if m.Title != "December 2026 in review 📊" || m.URL != "/#/reports?month=2026-12" || m.Body != "Cash: spent ฿3,000 (▲50% vs November 2026), earned ฿10,000, kept ฿7,000." {
		t.Errorf("month: %+v", m)
	}
	if n.st.Subs[0].Recapped != "2026-12" {
		t.Errorf("recapped: %q", n.st.Subs[0].Recapped)
	}

	// January ends while the PC is off for a week: no stale recap when it's back.
	now = time.Date(2027, 2, 8, 10, 0, 0, 0, time.Local)
	n.check()
	if len(out.msgs) != 2 || n.st.Subs[0].Recapped != "2027-01" {
		t.Fatalf("late: %+v %q", out.msgs, n.st.Subs[0].Recapped)
	}

	// Turned off: nothing.
	off := false
	n.st.Subs[0].Recap = &off
	now = time.Date(2027, 3, 1, 10, 0, 0, 0, time.Local)
	n.check()
	if len(out.msgs) != 2 {
		t.Fatalf("off: %+v", out.msgs)
	}
}
