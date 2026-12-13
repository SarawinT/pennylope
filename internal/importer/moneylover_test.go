package importer

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"pennylope/internal/store"
)

const sample = "\ufeff\"ID,Note,Amount,Category,Account,Currency,Date,Event,Exclude Report\"\n" +
	"\"1,,-123,Meal,My Money,THB,12/12/2026,,False\"\n" +
	"\"2,\"\"Eggs, Butter, Cheese\"\",-167.5,Food & Beverage,My Money,THB,01/11/2026,,False\"\n" +
	"\"3,,-40,Meal,My Money,THB,02/12/2026,,False\"\n" +
	"\"4,,-40,Meal,My Money,THB,02/12/2026,,False\"\n" +
	"\"5,Dividend,12.34,Stock,Port USD,USD,06/09/2020,,True\"\n"

func TestParseWrapped(t *testing.T) {
	rows, err := Parse(strings.NewReader(sample))
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 5 {
		t.Fatalf("rows %d", len(rows))
	}
	r := rows[1]
	if r.Note != "Eggs, Butter, Cheese" || r.Amount != -16750 || r.Date != "2026-11-01" || r.Category != "Food & Beverage" {
		t.Fatalf("%+v", r)
	}
	if !rows[4].ExcludeReport || rows[4].Currency != "USD" || rows[4].Amount != 1234 {
		t.Fatalf("%+v", rows[4])
	}
}

func TestImportIdempotent(t *testing.T) {
	s, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	rows, _ := Parse(strings.NewReader(sample))
	res, err := Import(s, rows)
	if err != nil {
		t.Fatal(err)
	}
	if res.Added != 5 || res.Accounts != 2 || res.Categories != 3 {
		t.Fatalf("%+v", res)
	}
	res, _ = Import(s, rows)
	if res.Added != 0 || res.Skipped != 5 {
		t.Fatalf("re-import duplicated: %+v", res)
	}
	cats, _ := s.Categories()
	ids := map[string]string{}
	for _, c := range cats {
		ids[c.Name] = c.ID
	}
	for _, c := range cats {
		if c.Name == "Stock" && c.Type != "income" {
			t.Fatalf("Stock type %s", c.Type)
		}
		if c.Name == "Meal" && c.ParentID != ids["Food & Beverage"] {
			t.Fatalf("Meal not grouped under Food & Beverage: %+v", c)
		}
		if c.Name == "Food & Beverage" && c.ParentID != "" {
			t.Fatalf("Food & Beverage should be top-level")
		}
	}
}

// TestRealExport runs against the user's export when PENNYLOPE_CSV (or FINMGR_CSV) points at it.
func TestRealExport(t *testing.T) {
	p := store.Env("CSV")
	if p == "" {
		t.Skip("PENNYLOPE_CSV not set")
	}
	f, err := os.Open(p)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	rows, err := Parse(f)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("parsed %d rows", len(rows))
	s, _ := store.Open(filepath.Join(t.TempDir(), "t.db"))
	defer s.Close()
	res, err := Import(s, rows)
	if err != nil {
		t.Fatal(err)
	}
	if res.Added != len(rows) {
		t.Fatalf("%+v", res)
	}
}
