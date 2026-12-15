package store

import (
	"fmt"
	"strconv"
	"time"
)

// MonthStartDay is the day of the month a budgeting month starts on (1-28, default 1).
func (s *Store) MonthStartDay() int {
	var v string
	s.db.QueryRow(`SELECT value FROM settings WHERE id='month_start_day' AND deleted=0`).Scan(&v)
	return ClampStartDay(v)
}

// WeekStartDay is the weekday a week starts on: 0 Sunday (the default) or 1 Monday.
func (s *Store) WeekStartDay() int {
	var v string
	s.db.QueryRow(`SELECT value FROM settings WHERE id='week_start_day' AND deleted=0`).Scan(&v)
	if v == "1" {
		return 1
	}
	return 0
}

// WeekRange returns the first and last date of the week holding date (YYYY-MM-DD), starting on weekday startDay.
func WeekRange(date string, startDay int) (from, to string) {
	t, err := time.Parse("2006-01-02", date)
	if err != nil {
		return date, date
	}
	start := t.AddDate(0, 0, -((int(t.Weekday()) - startDay + 7) % 7))
	return start.Format("2006-01-02"), start.AddDate(0, 0, 6).Format("2006-01-02")
}

// ClampStartDay parses a start day, falling back to 1 and limiting it to 1-28.
func ClampStartDay(v string) int {
	d, err := strconv.Atoi(v)
	if err != nil || d < 1 {
		return 1
	}
	return min(d, 28)
}

// A month "YYYY-MM" names one budgeting period. With start day d > 1 it runs
// from day d to day d-1 of the next calendar month, and is named after the
// month that holds most of its days: with d = 25, 25 Nov - 24 Dec is
// "December"; with d = 5, 5 Dec - 4 Jan is "December".

// PeriodRange returns the first and last date of month (YYYY-MM).
func PeriodRange(month string, startDay int) (from, to string, err error) {
	m, err := time.Parse("2006-01", month)
	if err != nil {
		return "", "", fmt.Errorf("month must be YYYY-MM")
	}
	if startDay <= 1 {
		return m.Format("2006-01-02"), m.AddDate(0, 1, -1).Format("2006-01-02"), nil
	}
	start := m
	if startDay > 15 {
		start = m.AddDate(0, -1, 0)
	}
	start = start.AddDate(0, 0, startDay-1)
	end := time.Date(start.Year(), start.Month()+1, startDay-1, 0, 0, 0, 0, time.UTC)
	return start.Format("2006-01-02"), end.Format("2006-01-02"), nil
}

// PeriodOf returns the month (YYYY-MM) a date (YYYY-MM-DD) falls in.
func PeriodOf(date string, startDay int) string {
	t, err := time.Parse("2006-01-02", date)
	if err != nil || startDay <= 1 {
		return date[:min(7, len(date))]
	}
	switch {
	case startDay > 15 && t.Day() >= startDay:
		t = time.Date(t.Year(), t.Month()+1, 1, 0, 0, 0, 0, time.UTC)
	case startDay <= 15 && t.Day() < startDay:
		t = time.Date(t.Year(), t.Month()-1, 1, 0, 0, 0, 0, time.UTC)
	}
	return t.Format("2006-01")
}

// PeriodSQL is the SQL expression for PeriodOf(col).
func PeriodSQL(col string, startDay int) string {
	if startDay <= 1 {
		return "substr(" + col + ",1,7)"
	}
	day := "CAST(substr(" + col + ",9,2) AS INTEGER)"
	if startDay > 15 {
		return fmt.Sprintf("CASE WHEN %s >= %d THEN strftime('%%Y-%%m', %s, 'start of month', '+1 month') ELSE substr(%s,1,7) END", day, startDay, col, col)
	}
	return fmt.Sprintf("CASE WHEN %s < %d THEN strftime('%%Y-%%m', %s, 'start of month', '-1 month') ELSE substr(%s,1,7) END", day, startDay, col, col)
}
