package tools

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"pennylope/internal/store"
)

func newStore(t *testing.T) *store.Store {
	t.Helper()
	s, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

// call runs a tool and returns its result as generic JSON.
func call(t *testing.T, s *store.Store, name, args string) map[string]any {
	t.Helper()
	res, err := Call(s, name, json.RawMessage(args))
	if err != nil {
		t.Fatalf("%s %s: %v", name, args, err)
	}
	b, _ := json.Marshal(res)
	var m map[string]any
	json.Unmarshal(b, &m)
	return m
}

func callErr(t *testing.T, s *store.Store, name, args, want string) {
	t.Helper()
	_, err := Call(s, name, json.RawMessage(args))
	if err == nil || !strings.Contains(err.Error(), want) {
		t.Fatalf("%s %s: want error containing %q, got %v", name, args, want, err)
	}
}

func balances(t *testing.T, s *store.Store) map[string]float64 {
	t.Helper()
	out := map[string]float64{}
	for _, a := range call(t, s, "list_accounts", `{}`)["accounts"].([]any) {
		m := a.(map[string]any)
		out[m["name"].(string)] = m["balance"].(float64)
	}
	return out
}

func TestTransfers(t *testing.T) {
	s := newStore(t)
	call(t, s, "create_account", `{"name":"Cash","initial_balance":1000}`)
	call(t, s, "create_account", `{"name":"Bank"}`)
	call(t, s, "create_account", `{"name":"Port","currency":"USD"}`)

	tr := call(t, s, "add_transfer", `{"from":"Cash","to":"Bank","amount":300,"date":"2026-12-01","note":"deposit"}`)
	if tr["amount"] != 300.0 || tr["to_amount"] != 300.0 || tr["from"] != "Cash" || tr["to"] != "Bank" {
		t.Fatalf("add_transfer: %v", tr)
	}
	if b := balances(t, s); b["Cash"] != 700 || b["Bank"] != 300 {
		t.Fatalf("balances after transfer: %v", b)
	}
	// reports leave transfers out: only the opening balance is income
	sum := call(t, s, "get_summary", `{"group_by":"all"}`)
	if tot := sum["totals"].([]any)[0].(map[string]any); tot["income"] != 1000.0 || tot["expense"] != 0.0 {
		t.Fatalf("summary counts the transfer: %v", tot)
	}
	found := call(t, s, "search_transactions", `{"type":"transfer"}`)
	if found["total"] != 2.0 {
		t.Fatalf("search type transfer: %v", found)
	}
	leg := found["transactions"].([]any)[0].(map[string]any)
	if leg["category"] != "Transfer" || leg["transfer_with"] == "" || leg["transfer_id"] != tr["transfer_id"] {
		t.Fatalf("leg output: %v", leg)
	}
	if n := call(t, s, "search_transactions", `{"type":"expense"}`)["total"]; n != 0.0 {
		t.Fatalf("expense search includes transfers: %v", n)
	}
	callErr(t, s, "update_transaction", `{"id":"`+tr["from_transaction_id"].(string)+`","amount":5}`, "update_transfer")

	call(t, s, "update_transfer", `{"id":"`+tr["to_transaction_id"].(string)+`","amount":400}`)
	if b := balances(t, s); b["Cash"] != 600 || b["Bank"] != 400 {
		t.Fatalf("balances after update: %v", b)
	}

	// across currencies the arrived amount is required, and kept on edits that don't touch it
	callErr(t, s, "add_transfer", `{"from":"Bank","to":"Port","amount":330}`, "to_amount")
	fx := call(t, s, "add_transfer", `{"from":"Bank","to":"Port","amount":330,"to_amount":10}`)
	call(t, s, "update_transfer", `{"id":"`+fx["transfer_id"].(string)+`","note":"to Dime"}`)
	if b := balances(t, s); b["Bank"] != 70 || b["Port"] != 10 {
		t.Fatalf("cross-currency balances: %v", b)
	}
	callErr(t, s, "update_transfer", `{"id":"`+fx["transfer_id"].(string)+`","amount":660}`, "to_amount")
	callErr(t, s, "add_transfer", `{"from":"Cash","to":"Cash","amount":1}`, "different accounts")

	// deleting one leg deletes the transfer
	del := call(t, s, "delete_transaction", `{"id":"`+fx["from_transaction_id"].(string)+`"}`)
	if n := len(del["deleted"].([]any)); n != 2 {
		t.Fatalf("deleted %d legs, want 2", n)
	}
	if b := balances(t, s); b["Bank"] != 400 || b["Port"] != 0 {
		t.Fatalf("balances after delete: %v", b)
	}
}

func TestLinkTransfer(t *testing.T) {
	s := newStore(t)
	call(t, s, "create_account", `{"name":"Bank","initial_balance":5000}`)
	call(t, s, "create_account", `{"name":"Fund","copy_categories_from":"Bank"}`)
	call(t, s, "create_category", `{"name":"Investment","type":"expense","account":"Bank"}`)
	call(t, s, "create_category", `{"name":"Mutual Fund","type":"income","account":"Fund"}`)
	out := call(t, s, "add_transaction", `{"amount":2000,"category":"Investment","account":"Bank","date":"2026-11-02"}`)
	in := call(t, s, "add_transaction", `{"amount":2000,"category":"Mutual Fund","account":"Fund","date":"2026-11-02"}`)
	callErr(t, s, "link_transfer", `{"ids":["`+out["id"].(string)+`","`+out["id"].(string)+`"]}`, "negative")
	res := call(t, s, "link_transfer", `{"ids":["`+in["id"].(string)+`","`+out["id"].(string)+`"]}`)
	linked := res["linked"].(map[string]any)
	if linked["from"] != "Bank" || linked["to"] != "Fund" || linked["amount"] != 2000.0 {
		t.Fatalf("link_transfer: %v", res)
	}
	sum := call(t, s, "get_summary", `{"from":"2026-11-01","to":"2026-11-30","group_by":"all"}`)
	if rows := sum["rows"].([]any); len(rows) != 0 {
		t.Fatalf("linked transfer still in reports: %v", rows)
	}
}

func TestGoals(t *testing.T) {
	s := newStore(t)
	call(t, s, "create_account", `{"name":"Main","initial_balance":10000}`)
	call(t, s, "create_account", `{"name":"Trip fund"}`)

	g := call(t, s, "create_goal", `{"name":"Japan","target":6000,"account":"Main","deadline":"2099-12-31","initial_amount":1000,"icon":"✈️"}`)
	if g["saved"] != 1000.0 || g["mode"] != "saved" || g["percent"] != 16.7 || g["per_month_needed"] == nil {
		t.Fatalf("create_goal: %v", g)
	}
	callErr(t, s, "create_goal", `{"name":"japan","target":1}`, "already exists")
	call(t, s, "add_to_goal", `{"goal":"Japan","amount":2000}`)
	call(t, s, "add_to_goal", `{"goal":"japan","amount":-500,"note":"oops"}`)

	// account mode follows the account's balance, transfers included
	call(t, s, "create_goal", `{"name":"Trip","target":1000,"account":"Trip fund","mode":"account"}`)
	callErr(t, s, "add_to_goal", `{"goal":"Trip","amount":5}`, "add_transfer")
	call(t, s, "add_transfer", `{"from":"Main","to":"Trip fund","amount":1200}`)

	list := call(t, s, "list_goals", `{}`)
	byName := map[string]map[string]any{}
	for _, x := range list["goals"].([]any) {
		m := x.(map[string]any)
		byName[m["name"].(string)] = m
	}
	if j := byName["Japan"]; j["saved"] != 2500.0 || j["remaining"] != 3500.0 || j["added_this_month"] != 1500.0 {
		t.Fatalf("Japan: %v", j)
	}
	if tr := byName["Trip"]; tr["saved"] != 1200.0 || tr["reached"] != true || tr["added_this_month"] != 1200.0 {
		t.Fatalf("Trip: %v", tr)
	}
	aside := list["set_aside_by_account"].([]any)[0].(map[string]any)
	if aside["account"] != "Main" || aside["set_aside"] != 2500.0 || aside["free"] != 6300.0 {
		t.Fatalf("set aside: %v", aside)
	}

	call(t, s, "update_goal", `{"goal":"Japan","target":2000,"deadline":""}`)
	if j := call(t, s, "list_goals", `{}`)["goals"].([]any)[0].(map[string]any); j["reached"] != true || j["deadline"] != nil {
		t.Fatalf("after update: %v", j)
	}
	call(t, s, "update_goal", `{"goal":"Trip","archived":true}`)
	if n := len(call(t, s, "list_goals", `{}`)["goals"].([]any)); n != 1 {
		t.Fatalf("archived goal listed: %d goals", n)
	}
	del := call(t, s, "update_goal", `{"goal":"Japan","delete":true}`)
	if del["entries_deleted"] != 3.0 {
		t.Fatalf("delete goal: %v", del)
	}
	if es, _ := s.GoalEntries(""); len(es) != 0 {
		t.Fatalf("entries left after delete: %d", len(es))
	}
}

func TestMonthIndex(t *testing.T) {
	if d := monthIndex("2027-01") - monthIndex("2026-12"); d != 1 {
		t.Fatalf("month difference %d", d)
	}
}

func TestAdjustBalance(t *testing.T) {
	s := newStore(t)
	call(t, s, "create_account", `{"name":"Cash","initial_balance":1000}`)

	up := call(t, s, "adjust_balance", `{"account":"Cash","balance":1250.5,"date":"2026-12-20"}`)
	if up["adjustment"] != 250.5 || up["previous_balance"] != 1000.0 || up["balance"] != 1250.5 {
		t.Fatalf("up: %v", up)
	}
	down := call(t, s, "adjust_balance", `{"account":"Cash","balance":900}`)
	if down["adjustment"] != -350.5 {
		t.Fatalf("down: %v", down)
	}
	if b := balances(t, s)["Cash"]; b != 900 {
		t.Fatalf("balance %v, want 900", b)
	}
	same := call(t, s, "adjust_balance", `{"account":"Cash","balance":900}`)
	if same["adjustment"] != 0.0 || same["transaction_id"] != nil {
		t.Fatalf("no-op: %v", same)
	}

	txs := call(t, s, "search_transactions", `{"query":"Adjust Balance"}`)["transactions"].([]any)
	if len(txs) != 2 {
		t.Fatalf("got %d adjustments", len(txs))
	}
	cats := map[string]bool{}
	for _, x := range txs {
		m := x.(map[string]any)
		if m["exclude_report"] != true {
			t.Errorf("adjustment not excluded from reports: %v", m)
		}
		cats[m["category"].(string)] = true
	}
	if !cats["Other Income"] || !cats["Other Expense"] {
		t.Errorf("categories %v", cats)
	}
	// reports leave them out: only the initial balance counts as income
	sum := call(t, s, "get_summary", `{"group_by":"all"}`)
	if b, _ := json.Marshal(sum); !strings.Contains(string(b), `"income":1000`) || strings.Contains(string(b), `"expense":350.5`) {
		t.Errorf("summary includes adjustments: %s", b)
	}
	callErr(t, s, "adjust_balance", `{"account":"Cash"}`, "balance is required")
}
