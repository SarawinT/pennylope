package store

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func open(t *testing.T) *Store {
	t.Helper()
	s, err := Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

func TestLWW(t *testing.T) {
	s := open(t)
	base := []Change{{Table: "accounts", ID: "a1", UpdatedAt: 100, Device: "x", Data: map[string]any{"name": "Old", "currency": "THB"}}}
	if n, err := s.Apply(base); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	// older write loses
	n, _ := s.Apply([]Change{{Table: "accounts", ID: "a1", UpdatedAt: 50, Device: "z", Data: map[string]any{"name": "Stale"}}})
	if n != 0 {
		t.Fatalf("stale accepted")
	}
	// same timestamp: higher device wins
	n, _ = s.Apply([]Change{{Table: "accounts", ID: "a1", UpdatedAt: 100, Device: "y", Data: map[string]any{"name": "Tie", "currency": "THB"}}})
	if n != 1 {
		t.Fatalf("tie-break failed")
	}
	// re-applying the same version is a no-op (idempotent)
	n, _ = s.Apply([]Change{{Table: "accounts", ID: "a1", UpdatedAt: 100, Device: "y", Data: map[string]any{"name": "Tie"}}})
	if n != 0 {
		t.Fatalf("not idempotent")
	}
	acc, _ := s.Accounts()
	if len(acc) != 1 || acc[0].Name != "Tie" {
		t.Fatalf("got %+v", acc)
	}
	// local Put after observing a future remote timestamp must still win
	if _, err := s.Apply([]Change{{Table: "accounts", ID: "a2", UpdatedAt: 1 << 50, Device: "far", Data: map[string]any{"name": "Future"}}}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Put("accounts", "a2", map[string]any{"name": "Mine"}, false); err != nil {
		t.Fatal(err)
	}
	if id, _ := s.FindByName("accounts", "mine"); id != "a2" {
		t.Fatalf("hybrid clock did not advance past remote")
	}
}

func TestChangesSinceAndDelete(t *testing.T) {
	s := open(t)
	s.Put("accounts", "a", map[string]any{"name": "Cash", "currency": "THB"}, false)
	s.Put("categories", "c", map[string]any{"name": "Meal", "type": "expense"}, false)
	s.Put("transactions", "t", map[string]any{"date": "2026-12-01", "amount": float64(-12345), "account_id": "a", "category_id": "c"}, false)
	all, cur, err := s.ChangesSince(0)
	if err != nil || len(all) != 3 || cur != 3 {
		t.Fatalf("changes %d cursor %d err %v", len(all), cur, err)
	}
	if all[2].Data["amount"].(int64) != -12345 {
		t.Fatalf("amount %v", all[2].Data["amount"])
	}
	s.Put("transactions", "t", all[2].Data, true)
	ch, cur2, _ := s.ChangesSince(cur)
	if len(ch) != 1 || !ch[0].Deleted || cur2 != 4 {
		t.Fatalf("tombstone not emitted: %+v", ch)
	}
	txs, total, _ := s.Transactions(TxFilter{})
	if total != 0 || len(txs) != 0 {
		t.Fatalf("deleted tx still listed")
	}
	acc, _ := s.Accounts()
	if acc[0].Balance != 0 {
		t.Fatalf("balance counts deleted tx")
	}
}

func TestSummary(t *testing.T) {
	s := open(t)
	s.Put("accounts", "a", map[string]any{"name": "Cash", "currency": "THB"}, false)
	s.Put("categories", "c", map[string]any{"name": "Meal", "type": "expense"}, false)
	s.Put("categories", "s", map[string]any{"name": "Salary", "type": "income"}, false)
	s.Put("transactions", "1", map[string]any{"date": "2026-11-01", "amount": -100, "account_id": "a", "category_id": "c"}, false)
	s.Put("transactions", "2", map[string]any{"date": "2026-11-02", "amount": -50, "account_id": "a", "category_id": "c"}, false)
	s.Put("transactions", "3", map[string]any{"date": "2026-11-03", "amount": 1000, "account_id": "a", "category_id": "s"}, false)
	s.Put("transactions", "4", map[string]any{"date": "2026-11-03", "amount": -999, "account_id": "a", "category_id": "c", "exclude_report": true}, false)
	rows, err := s.Summary(TxFilter{From: "2026-11-01", To: "2026-11-30"}, "category")
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 2 || rows[0].Key != "Meal" || rows[0].Expense != -150 || rows[1].Income != 1000 {
		t.Fatalf("%+v", rows)
	}
}

func TestAssignCategoryAccounts(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.db")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	// legacy data: categories without an account
	s.Put("accounts", "a1", map[string]any{"name": "Main", "currency": "THB", "sort": 0}, false)
	s.Put("accounts", "a2", map[string]any{"name": "Port", "currency": "USD", "sort": 1}, false)
	s.Put("categories", "grp", map[string]any{"name": "Food", "type": "expense"}, false)
	s.Put("categories", "meal", map[string]any{"name": "Meal", "type": "expense", "parent_id": "grp"}, false)
	s.Put("categories", "sell", map[string]any{"name": "Sell", "type": "expense"}, false)
	s.Put("categories", "unused", map[string]any{"name": "Books", "type": "expense"}, false)
	tx := func(id, acc, cat string) {
		s.Put("transactions", id, map[string]any{"date": "2026-01-01", "amount": -100, "account_id": acc, "category_id": cat}, false)
	}
	tx("t1", "a1", "meal")
	tx("t2", "a1", "meal")
	tx("t3", "a2", "meal")
	tx("t4", "a2", "sell")
	tx("t5", "a2", "sell")
	tx("t6", "a1", "sell")
	s.Close()

	s, err = Open(path) // runs the assignment
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	cats, _ := s.Categories()
	by := map[string]Category{}
	key := func(c Category) string { return c.AccountID + "/" + c.Name }
	for _, c := range cats {
		if c.AccountID == "" {
			all, _, _ := s.ChangesSince(0)
			for _, ch := range all {
				if ch.Table == "categories" {
					t.Logf("%s seq=%d u=%d %v", ch.ID, ch.Seq, ch.UpdatedAt, ch.Data)
				}
			}
			t.Fatalf("category left without account: %+v", c)
		}
		by[key(c)] = c
	}
	for _, k := range []string{"a1/Food", "a1/Meal", "a2/Food", "a2/Meal", "a1/Sell", "a2/Sell", "a1/Books"} {
		if _, ok := by[k]; !ok {
			t.Fatalf("missing %s; have %v", k, by)
		}
	}
	if len(cats) != 7 {
		t.Fatalf("expected 7 categories, got %d", len(cats))
	}
	if by["a1/Meal"].ID != "meal" || by["a2/Sell"].ID != "sell" {
		t.Fatalf("original should stay with the most-used account")
	}
	if by["a2/Meal"].ParentID != by["a2/Food"].ID || by["a1/Meal"].ParentID != "grp" {
		t.Fatalf("groups not kept per account")
	}
	txs, _, _ := s.Transactions(TxFilter{Limit: 100})
	for _, x := range txs {
		c := map[string]Category{}
		for _, cc := range cats {
			c[cc.ID] = cc
		}
		if c[x.CategoryID].AccountID != x.AccountID {
			t.Fatalf("transaction %s points at another account's category", x.ID)
		}
	}
	// idempotent
	n1, _ := s.Meta("seq")
	s.assignCategoryAccounts()
	if n2, _ := s.Meta("seq"); n1 != n2 {
		t.Fatalf("second run changed data")
	}
}

func TestCreatedAtOrder(t *testing.T) {
	s := open(t)
	put := func(id string, tr Transaction) {
		if _, err := s.Put("transactions", id, tr.Data(), false); err != nil {
			t.Fatal(err)
		}
	}
	put("a", Transaction{Date: "2026-12-01", Amount: -100, Note: "first"})
	put("b", Transaction{Date: "2026-12-01", Amount: -200, Note: "second"})
	put("c", Transaction{Date: "2026-11-30", Amount: -300, Note: "older day"})
	var before int64
	s.db.QueryRow(`SELECT created_at FROM transactions WHERE id='a'`).Scan(&before)
	if before == 0 {
		t.Fatal("new row got no created_at")
	}
	put("a", Transaction{Date: "2026-12-01", Amount: -150, Note: "first, edited"}) // edit keeps creation time
	var after int64
	s.db.QueryRow(`SELECT created_at FROM transactions WHERE id='a'`).Scan(&after)
	if after != before {
		t.Fatalf("edit changed created_at: %d -> %d", before, after)
	}
	txs, _, err := s.Transactions(TxFilter{Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, x := range txs {
		got = append(got, x.ID)
	}
	if strings.Join(got, ",") != "b,a,c" {
		t.Fatalf("order = %v, want b,a,c", got)
	}
}

// The data folder and database left by the old name (finmgr) move to the new one once, and
// an existing new folder is never overwritten.
func TestLegacyDataMoves(t *testing.T) {
	base := t.TempDir()
	t.Setenv("XDG_DATA_HOME", base)
	t.Setenv("PENNYLOPE_DIR", "")
	t.Setenv("FINMGR_DIR", "")
	old := filepath.Join(base, "finmgr")
	if err := os.MkdirAll(old, 0o700); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{"finmgr.db", "finmgr.db-wal", "ca.crt"} {
		os.WriteFile(filepath.Join(old, f), []byte(f), 0o600)
	}
	dir := DefaultDir()
	if dir != filepath.Join(base, "pennylope") {
		t.Fatalf("dir = %s", dir)
	}
	db := DBPath(dir)
	for _, f := range []string{"pennylope.db", "pennylope.db-wal", "ca.crt"} {
		if _, err := os.Stat(filepath.Join(dir, f)); err != nil {
			t.Errorf("%s not moved: %v", f, err)
		}
	}
	if b, _ := os.ReadFile(db); string(b) != "finmgr.db" {
		t.Errorf("db content = %q", b)
	}
	if _, err := os.Stat(old); !os.IsNotExist(err) {
		t.Errorf("old folder still there")
	}
	// a later finmgr folder (say, an old binary ran again) is left alone
	os.MkdirAll(old, 0o700)
	os.WriteFile(filepath.Join(old, "finmgr.db"), []byte("stale"), 0o600)
	DefaultDir()
	if b, _ := os.ReadFile(db); string(b) != "finmgr.db" {
		t.Errorf("new data overwritten: %q", b)
	}
	t.Setenv("FINMGR_DIR", "/legacy/env")
	if DefaultDir() != "/legacy/env" {
		t.Errorf("FINMGR_DIR not honoured")
	}
}

// An older app version writes a transaction without transfer_id: the hub keeps
// the stored link instead of breaking the transfer.
func TestTransferIDKeptForOldWriters(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	leg := Transaction{Date: "2026-12-01", Amount: -100, AccountID: "a", ExcludeReport: true, TransferID: "tr1"}
	if _, err := s.Put("transactions", "x", leg.Data(), false); err != nil {
		t.Fatal(err)
	}
	old := leg.Data()
	delete(old, "transfer_id")
	old["note"] = "edited on an old phone"
	if _, err := s.Put("transactions", "x", old, false); err != nil {
		t.Fatal(err)
	}
	legs, err := s.TransferLegs("tr1")
	if err != nil || len(legs) != 1 || legs[0].Note != "edited on an old phone" {
		t.Fatalf("legs %v, err %v", legs, err)
	}
	// a writer that knows the column can still clear it
	leg.TransferID = ""
	if _, err := s.Put("transactions", "x", leg.Data(), false); err != nil {
		t.Fatal(err)
	}
	if legs, _ := s.TransferLegs("tr1"); len(legs) != 0 {
		t.Fatalf("transfer_id not cleared: %v", legs)
	}
}

func TestAccountTypeKeptForOldWriters(t *testing.T) {
	s := open(t)
	typeOf := func(id string) string {
		t.Helper()
		as, err := s.Accounts()
		if err != nil {
			t.Fatal(err)
		}
		for _, a := range as {
			if a.ID == id {
				return a.Type
			}
		}
		t.Fatalf("account %s missing", id)
		return ""
	}
	// a new account without a type is a saving account
	if _, err := s.Put("accounts", "a1", map[string]any{"name": "Wallet", "currency": "THB"}, false); err != nil {
		t.Fatal(err)
	}
	if got := typeOf("a1"); got != AccountSaving {
		t.Fatalf("default type = %q", got)
	}
	if _, err := s.Put("accounts", "a2", Account{Name: "Broker", Currency: "USD", Type: AccountStock}.Data(), false); err != nil {
		t.Fatal(err)
	}
	// an older app version that doesn't send type keeps the stored one
	if _, err := s.Put("accounts", "a2", map[string]any{"name": "Broker 2", "currency": "USD"}, false); err != nil {
		t.Fatal(err)
	}
	if got := typeOf("a2"); got != AccountStock {
		t.Fatalf("type after old write = %q", got)
	}
	// changing it works
	if _, err := s.Put("accounts", "a2", Account{Name: "Broker 2", Currency: "USD", Type: AccountSaving}.Data(), false); err != nil {
		t.Fatal(err)
	}
	if got := typeOf("a2"); got != AccountSaving {
		t.Fatalf("type after change = %q", got)
	}
}

// Stock fields survive writers that leave them out (older app versions, category
// merges, transfer edits) and are cleared only when a writer sends them.
func TestStockFieldsKeptForOldWriters(t *testing.T) {
	s := open(t)
	get := func() Transaction {
		t.Helper()
		txs, _, err := s.Transactions(TxFilter{ID: "x", Limit: 1})
		if err != nil || len(txs) != 1 {
			t.Fatalf("txs %v, err %v", txs, err)
		}
		return txs[0]
	}
	buy := Transaction{Date: "2026-12-01", Amount: 8068, AccountID: "a", CategoryID: "c", Note: "AMD Dime", Symbol: "AMD", Quantity: 0.541042, Price: 149.12}
	if _, err := s.Put("transactions", "x", buy.Data(), false); err != nil {
		t.Fatal(err)
	}
	if g := get(); g.Symbol != "AMD" || g.Quantity != 0.541042 || g.Price != 149.12 {
		t.Fatalf("stored %+v", g)
	}
	// JSON from the browser: numbers arrive as float64, from an old phone without the fields
	if _, err := s.Put("transactions", "x", map[string]any{"date": "2026-12-01", "amount": float64(8068), "account_id": "a", "category_id": "c", "note": "edited", "transfer_id": ""}, false); err != nil {
		t.Fatal(err)
	}
	if g := get(); g.Note != "edited" || g.Symbol != "AMD" || g.Quantity != 0.541042 || g.Price != 149.12 {
		t.Fatalf("after old write %+v", g)
	}
	// a Go writer that loaded the row without stock fields keeps them too
	plain := Transaction{Date: "2026-12-02", Amount: 8068, AccountID: "a", CategoryID: "c2"}
	if _, err := s.Put("transactions", "x", plain.Data(), false); err != nil {
		t.Fatal(err)
	}
	if g := get(); g.CategoryID != "c2" || g.Symbol != "AMD" {
		t.Fatalf("after plain write %+v", g)
	}
	// clearing on purpose
	plain.StockSet = true
	if _, err := s.Put("transactions", "x", plain.Data(), false); err != nil {
		t.Fatal(err)
	}
	if g := get(); g.Symbol != "" || g.Quantity != 0 || g.Price != 0 {
		t.Fatalf("not cleared %+v", g)
	}
}
