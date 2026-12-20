package tools

import (
	"testing"
	"time"
)

func TestStatementDates(t *testing.T) {
	for _, c := range []struct {
		date     string
		close    int
		from, to string
	}{
		{"2026-12-20", 15, "2026-12-16", "2027-01-15"},
		{"2026-12-15", 15, "2026-11-16", "2026-12-15"},
		{"2027-02-10", 31, "2027-02-01", "2027-02-28"},
		{"2027-03-01", 30, "2027-03-01", "2027-03-30"},
	} {
		if f, to := statementOf(c.date, c.close); f != c.from || to != c.to {
			t.Errorf("statementOf(%s, %d) = %s..%s, want %s..%s", c.date, c.close, f, to, c.from, c.to)
		}
	}
	for _, c := range []struct {
		to       string
		due      int
		wantDate string
	}{{"2026-12-15", 3, "2027-01-03"}, {"2026-12-05", 25, "2026-12-25"}, {"2027-01-31", 30, "2027-02-28"}} {
		if got := dueOf(c.to, c.due); got != c.wantDate {
			t.Errorf("dueOf(%s, %d) = %s, want %s", c.to, c.due, got, c.wantDate)
		}
	}
}

func TestCards(t *testing.T) {
	s := newStore(t)
	call(t, s, "create_account", `{"name":"Cash","initial_balance":10000}`)
	call(t, s, "create_category", `{"name":"Meal","type":"expense"}`)
	callErr(t, s, "mark_card_paid", `{"card":"KTC"}`, "no credit cards yet")
	call(t, s, "create_card", `{"name":"KTC","close_day":15,"due_day":3,"limit":5000}`)

	// one on the last day of the previous statement, one today
	now := time.Now().Format(ymd)
	cf, _ := statementOf(now, 15)
	lastDay := dayBefore(cf)
	call(t, s, "add_transaction", `{"amount":300,"category":"Meal","card":"ktc","date":"`+lastDay+`"}`)
	call(t, s, "add_transaction", `{"amount":120,"category":"Meal","card":"KTC","date":"`+now+`"}`)
	call(t, s, "add_transaction", `{"amount":999,"category":"Meal","date":"`+now+`"}`) // not on the card

	card := call(t, s, "list_cards", `{}`)["cards"].([]any)[0].(map[string]any)
	cur, last := card["current_statement"].(map[string]any), card["last_statement"].(map[string]any)
	if cur["spent"] != 120.0 || last["spent"] != 300.0 || last["paid"] != false || card["owed"] != 420.0 || card["limit_used_percent"] != 8.4 {
		t.Fatalf("card = %v", card)
	}
	call(t, s, "mark_card_paid", `{"card":"KTC"}`)
	card = call(t, s, "list_cards", `{}`)["cards"].([]any)[0].(map[string]any)
	if card["last_statement"].(map[string]any)["paid"] != true || card["owed"] != 120.0 {
		t.Fatalf("after paying: %v", card)
	}
	if n := call(t, s, "search_transactions", `{"card":"KTC"}`)["total"]; n != 2.0 {
		t.Fatalf("card filter found %v", n)
	}
	// update without card keeps it; card "" clears it
	tx := call(t, s, "search_transactions", `{"card":"KTC","from":"`+now+`"}`)["transactions"].([]any)[0].(map[string]any)
	call(t, s, "update_transaction", `{"id":"`+tx["id"].(string)+`","note":"lunch"}`)
	if n := call(t, s, "search_transactions", `{"card":"KTC"}`)["total"]; n != 2.0 {
		t.Fatalf("an update without card dropped it: %v", n)
	}
	call(t, s, "update_transaction", `{"id":"`+tx["id"].(string)+`","card":""}`)
	if n := call(t, s, "search_transactions", `{"card":"KTC"}`)["total"]; n != 1.0 {
		t.Fatalf("card \"\" didn't clear it: %v", n)
	}
}
