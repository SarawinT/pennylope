package store

import (
	"path/filepath"
	"testing"
)

func TestPeriods(t *testing.T) {
	cases := []struct {
		month    string
		day      int
		from, to string
	}{
		{"2026-12", 1, "2026-12-01", "2026-12-31"},
		{"2026-12", 25, "2026-11-25", "2026-12-24"},
		{"2026-01", 25, "2025-12-25", "2026-01-24"},
		{"2026-03", 28, "2026-02-28", "2026-03-27"},
		{"2026-12", 5, "2026-12-05", "2027-01-04"},
	}
	for _, c := range cases {
		from, to, err := PeriodRange(c.month, c.day)
		if err != nil || from != c.from || to != c.to {
			t.Errorf("PeriodRange(%s,%d) = %s..%s %v, want %s..%s", c.month, c.day, from, to, err, c.from, c.to)
		}
		for _, d := range []string{from, to} {
			if got := PeriodOf(d, c.day); got != c.month {
				t.Errorf("PeriodOf(%s,%d) = %s, want %s", d, c.day, got, c.month)
			}
		}
	}

	s, err := Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	s.Put("accounts", "a", map[string]any{"name": "A", "currency": "THB"}, false)
	for i, d := range []string{"2026-11-24", "2026-11-25", "2026-12-24", "2026-12-25"} {
		s.Put("transactions", string(rune('a'+i)), map[string]any{"date": d, "amount": -100, "account_id": "a"}, false)
	}
	s.Put("settings", "month_start_day", map[string]any{"value": "25"}, false)
	if s.MonthStartDay() != 25 {
		t.Fatal("start day not stored")
	}
	rows, _ := s.Summary(TxFilter{}, "month")
	got := map[string]int64{}
	for _, r := range rows {
		got[r.Key] = r.Count
	}
	if got["2026-11"] != 1 || got["2026-12"] != 2 || got["2027-01"] != 1 {
		t.Fatalf("month grouping with start day 25: %v", got)
	}
}

func TestWeekRange(t *testing.T) {
	for _, c := range []struct {
		date     string
		start    int
		from, to string
	}{
		{"2026-12-16", 0, "2026-12-13", "2026-12-19"}, // a Wednesday, weeks from Sunday
		{"2026-12-13", 0, "2026-12-13", "2026-12-19"}, // the Sunday itself
		{"2026-12-16", 1, "2026-12-14", "2026-12-20"}, // from Monday
		{"2026-12-13", 1, "2026-12-07", "2026-12-13"}, // a Sunday ends a Monday week
		{"2027-01-01", 0, "2026-12-27", "2027-01-02"}, // across a year end
	} {
		if f, to := WeekRange(c.date, c.start); f != c.from || to != c.to {
			t.Errorf("%s from %d: %s – %s, want %s – %s", c.date, c.start, f, to, c.from, c.to)
		}
	}
}
