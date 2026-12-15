package mcp

import (
	"bytes"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"pennylope/internal/store"
)

func TestStdioSession(t *testing.T) {
	s, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	srv := &Server{Store: s, Version: "test"}
	in := strings.Join([]string{
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}`,
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		`{"jsonrpc":"2.0","id":2,"method":"tools/list"}`,
		`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"create_account","arguments":{"name":"Cash","initial_balance":1000}}}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"create_category","arguments":{"name":"Meal","type":"expense"}}}`,
		`{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"add_transaction","arguments":{"amount":120.5,"category":"meal","date":"2026-12-01","note":"lunch"}}}`,
		`{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"get_summary","arguments":{"from":"2026-12-01","to":"2026-12-31","type":"expense"}}}`,
		`{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"add_transaction","arguments":{"amount":5,"category":"Nope"}}}`,
		`{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"list_accounts","arguments":{}}}`,
	}, "\n")
	var out bytes.Buffer
	if err := srv.ServeStdio(strings.NewReader(in), &out); err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 8 {
		t.Fatalf("expected 8 responses, got %d:\n%s", len(lines), out.String())
	}
	text := func(i int) (string, bool) {
		var r struct {
			Result struct {
				IsError bool `json:"isError"`
				Content []struct{ Text string }
			}
		}
		json.Unmarshal([]byte(lines[i]), &r)
		return r.Result.Content[0].Text, r.Result.IsError
	}
	if !strings.Contains(lines[1], `"search_transactions"`) {
		t.Fatal("tools/list missing tools")
	}
	if txt, isErr := text(4); isErr || !strings.Contains(txt, `"amount": -120.5`) {
		t.Fatalf("add_transaction: %s", txt)
	}
	if txt, _ := text(5); !strings.Contains(txt, `"expense": 120.5`) {
		t.Fatalf("summary: %s", txt)
	}
	if txt, isErr := text(6); !isErr || !strings.Contains(txt, "available: Meal") {
		t.Fatalf("expected helpful error, got %s", txt)
	}
	if txt, _ := text(7); !strings.Contains(txt, `"balance": 879.5`) {
		t.Fatalf("balance: %s", txt)
	}
}

func TestCategoryGroups(t *testing.T) {
	s, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	srv := &Server{Store: s, Version: "test"}
	call := func(name, args string) (string, bool) {
		r := srv.Handle([]byte(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"` + name + `","arguments":` + args + `}}`))
		res := r.Result.(map[string]any)
		txt := res["content"].([]any)[0].(map[string]any)["text"].(string)
		isErr, _ := res["isError"].(bool)
		return txt, isErr
	}
	for _, a := range []string{
		`{"name":"Cash"}`,
	} {
		if txt, e := call("create_account", a); e {
			t.Fatal(txt)
		}
	}
	for _, a := range []string{
		`{"name":"Food & Beverage","type":"expense"}`,
		`{"name":"Meal","type":"expense","parent":"food & beverage"}`,
		`{"name":"Dessert","type":"expense"}`,
		`{"name":"Salary","type":"income"}`,
	} {
		if txt, e := call("create_category", a); e {
			t.Fatal(txt)
		}
	}
	if txt, e := call("update_category", `{"category":"Dessert","parent":"Food & Beverage"}`); e {
		t.Fatal(txt)
	}
	if txt, e := call("update_category", `{"category":"Salary","parent":"Food & Beverage"}`); !e || !strings.Contains(txt, "income") {
		t.Fatalf("type mismatch not rejected: %s", txt)
	}
	if txt, e := call("update_category", `{"category":"Food & Beverage","parent":"Meal"}`); !e {
		t.Fatalf("nesting not rejected: %s", txt)
	}
	call("add_transactions", `{"transactions":[{"amount":100,"category":"Meal","date":"2026-12-01"},{"amount":50,"category":"Dessert","date":"2026-12-02"},{"amount":20,"category":"Food & Beverage","date":"2026-12-03"}]}`)
	if txt, _ := call("search_transactions", `{"category":["Food & Beverage"]}`); !strings.Contains(txt, `"total": 3`) {
		t.Fatalf("parent filter should include children: %s", txt)
	}
	if txt, _ := call("get_summary", `{"group_by":"category_group"}`); !strings.Contains(txt, `"key": "Food & Beverage"`) || !strings.Contains(txt, `"expense": 170`) {
		t.Fatalf("group summary: %s", txt)
	}
	call("set_budget", `{"category":"Food & Beverage","amount":500}`)
	if txt, _ := call("list_budgets", `{"month":"2026-12"}`); !strings.Contains(txt, `"spent": 170`) {
		t.Fatalf("group budget should count children: %s", txt)
	}
	if txt, _ := call("list_categories", `{}`); !strings.Contains(txt, `"parent": "Food & Beverage"`) {
		t.Fatalf("list_categories parent: %s", txt)
	}
	// deleting the group frees its children
	call("update_category", `{"category":"Food & Beverage","merge_into":"Meal"}`)
	cs, _ := s.Categories()
	for _, c := range cs {
		if c.ParentID != "" {
			t.Fatalf("orphan still points at deleted group: %+v", c)
		}
	}
}

func TestCategoriesPerAccount(t *testing.T) {
	s, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	srv := &Server{Store: s, Version: "test"}
	call := func(name, args string) (string, bool) {
		r := srv.Handle([]byte(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"` + name + `","arguments":` + args + `}}`))
		res := r.Result.(map[string]any)
		isErr, _ := res["isError"].(bool)
		return res["content"].([]any)[0].(map[string]any)["text"].(string), isErr
	}
	must := func(name, args string) string {
		txt, e := call(name, args)
		if e {
			t.Fatalf("%s %s: %s", name, args, txt)
		}
		return txt
	}
	must("create_account", `{"name":"Wallet"}`)
	must("create_category", `{"name":"Meal","type":"expense","account":"Wallet"}`)
	must("create_category", `{"name":"Sell","type":"income","account":"Wallet"}`)
	if txt := must("create_account", `{"name":"Port","currency":"USD","copy_categories_from":"Wallet"}`); !strings.Contains(txt, `"categories_copied": 2`) {
		t.Fatalf("copy: %s", txt)
	}
	must("add_transaction", `{"amount":10,"category":"Sell","account":"Port","date":"2026-12-01"}`)
	must("add_transaction", `{"amount":20,"category":"Sell","account":"Wallet","date":"2026-12-01"}`)
	if txt := must("list_categories", `{"account":"Port"}`); strings.Count(txt, `"account": "Port"`) != 2 || strings.Contains(txt, `"account": "Wallet"`) {
		t.Fatalf("list by account: %s", txt)
	}
	if txt, e := call("update_category", `{"category":"Sell","icon":"💸"}`); !e || !strings.Contains(txt, "several accounts") {
		t.Fatalf("ambiguous name should be rejected: %s", txt)
	}
	must("update_category", `{"category":"Sell","account":"Port","icon":"💸"}`)
	if txt := must("search_transactions", `{"category":["Sell"]}`); !strings.Contains(txt, `"total": 2`) {
		t.Fatalf("name filter should span accounts: %s", txt)
	}
	if txt := must("search_transactions", `{"category":["Sell"],"account":"Port"}`); !strings.Contains(txt, `"total": 1`) {
		t.Fatalf("account+name filter: %s", txt)
	}
	// moving a transaction to another account switches to that account's same-named category
	out := must("search_transactions", `{"account":"Port"}`)
	id := out[strings.Index(out, `"id": "`)+7:]
	id = id[:strings.Index(id, `"`)]
	if txt := must("update_transaction", `{"id":"`+id+`","account":"Wallet"}`); !strings.Contains(txt, `"account": "Wallet"`) {
		t.Fatalf("move: %s", txt)
	}
	cs, _ := s.Categories()
	accOf := map[string]string{}
	for _, c := range cs {
		accOf[c.ID] = c.AccountID
	}
	txs, _, _ := s.Transactions(store.TxFilter{Limit: 10})
	for _, x := range txs {
		if accOf[x.CategoryID] != x.AccountID {
			t.Fatalf("transaction %s uses a category from another account", x.ID)
		}
	}
	if txt, e := call("add_transaction", `{"amount":5,"category":"Meal","account":"Port"}`); e {
		t.Fatalf("copied Meal should exist in Port: %s", txt)
	}
}

func TestMonthStartDay(t *testing.T) {
	s, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	srv := &Server{Store: s, Version: "test"}
	call := func(name, args string) (string, bool) {
		r := srv.Handle([]byte(`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"` + name + `","arguments":` + args + `}}`))
		res := r.Result.(map[string]any)
		isErr, _ := res["isError"].(bool)
		return res["content"].([]any)[0].(map[string]any)["text"].(string), isErr
	}
	if txt, e := call("get_settings", `{}`); e || !strings.Contains(txt, `"month_start_day": 1`) {
		t.Fatalf("default: %s", txt)
	}
	if txt, e := call("update_settings", `{"month_start_day":25}`); e || !strings.Contains(txt, `"month_start_day": 25`) {
		t.Fatalf("update: %s", txt)
	}
	if txt, e := call("update_settings", `{"month_start_day":31}`); !e {
		t.Fatalf("31 should be rejected: %s", txt)
	}
	if txt, e := call("get_settings", `{}`); e || !strings.Contains(txt, `"week_start": "sunday"`) {
		t.Fatalf("week default: %s", txt)
	}
	if txt, e := call("update_settings", `{"week_start":"monday"}`); e || !strings.Contains(txt, `"week_start": "monday"`) || !strings.Contains(txt, `"month_start_day": 25`) {
		t.Fatalf("week update: %s", txt)
	}
	if txt, e := call("update_settings", `{"week_start":"friday"}`); !e {
		t.Fatalf("friday should be rejected: %s", txt)
	}
	if txt, e := call("update_settings", `{}`); !e {
		t.Fatalf("nothing to change should be rejected: %s", txt)
	}
	call("create_account", `{"name":"W"}`)
	call("create_category", `{"name":"Meal","type":"expense"}`)
	call("set_budget", `{"category":"Meal","amount":1000}`)
	call("add_transaction", `{"amount":-100,"category":"Meal","date":"2026-11-24"}`)
	call("add_transaction", `{"amount":-200,"category":"Meal","date":"2026-11-25"}`)
	call("add_transaction", `{"amount":-400,"category":"Meal","date":"2026-12-25"}`)
	txt, _ := call("list_budgets", `{"month":"2026-12"}`)
	if !strings.Contains(txt, `"from": "2026-11-25"`) || !strings.Contains(txt, `"spent": 200`) {
		t.Fatalf("budget period: %s", txt)
	}
}
