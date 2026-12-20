package tools

// Credit cards. A transaction marked with a card (card_id) is paid with it: the money still leaves the
// account when it's added, and the card adds up what was put on it per statement. A statement closes on the
// card's close_day each month and is due on the next due_day after that; paid_until is the last day of the
// newest statement marked paid.

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"pennylope/internal/store"
)

func cardTools() []Tool {
	return []Tool{
		{Name: "list_cards", ReadOnly: true, Description: "Credit cards with where each stands: the statement running now (spent so far), the last statement (spent, due date, whether it's marked paid), what's owed since the last paid statement, and how much of the credit limit that is. Transactions are paid with a card when their card field is set (see search_transactions' card filter).",
			InputSchema: obj(map[string]any{"include_archived": boolean("Also list archived cards")}), handler: listCards},
		{Name: "create_card", Description: "Add a credit card used from an account. Mark transactions paid with it through add_transaction / update_transaction's card field.",
			InputSchema: obj(map[string]any{
				"name": str("Name, e.g. KTC Visa"), "account": str("Account it's used from (name or id; default: the first saving account)"),
				"close_day": num("Day of the month the statement closes, 1-31 (31 = the month's last day)"),
				"due_day":   num("Day of the month payment is due, 1-31: the next such day after the statement closes"),
				"limit":     num("Credit limit in the account's currency, major units (optional)"),
			}, "name", "close_day", "due_day"), handler: createCard},
		{Name: "mark_card_paid", Description: "Mark a card's last closed statement paid (or, with paid false, unpaid again). Nothing moves between accounts: the money left the account when each transaction was added.",
			InputSchema: obj(map[string]any{"card": str("Card name or id"), "paid": boolean("true (default) to mark paid, false to unmark")}, "card"), handler: markCardPaid},
	}
}

func lastDay(y int, m time.Month) int { return time.Date(y, m+1, 0, 0, 0, 0, 0, time.Local).Day() }

// dayIn is day d of the month holding t, or the month's last day when it's shorter.
func dayIn(t time.Time, d int) time.Time {
	if n := lastDay(t.Year(), t.Month()); d > n {
		d = n
	}
	if d < 1 {
		d = 1
	}
	return time.Date(t.Year(), t.Month(), d, 0, 0, 0, 0, time.Local)
}

func monthAfter(t time.Time, n int) time.Time {
	return time.Date(t.Year(), t.Month()+time.Month(n), 1, 0, 0, 0, 0, time.Local)
}

const ymd = "2006-01-02"

// statementOf is the statement a date falls in: from the day after the previous closing day to the next one.
func statementOf(date string, closeDay int) (from, to string) {
	t, _ := time.ParseInLocation(ymd, date, time.Local)
	end := dayIn(t, closeDay)
	if t.After(end) {
		end = dayIn(monthAfter(t, 1), closeDay)
	}
	return dayIn(monthAfter(end, -1), closeDay).AddDate(0, 0, 1).Format(ymd), end.Format(ymd)
}

// dueOf is when a statement ending on `to` is due: the next due day after it closes.
func dueOf(to string, dueDay int) string {
	t, _ := time.ParseInLocation(ymd, to, time.Local)
	if d := dayIn(t, dueDay); d.After(t) {
		return d.Format(ymd)
	}
	return dayIn(monthAfter(t, 1), dueDay).Format(ymd)
}

func dayBefore(date string) string {
	t, _ := time.ParseInLocation(ymd, date, time.Local)
	return t.AddDate(0, 0, -1).Format(ymd)
}

// cardSpent is what was put on a card between two dates (refunds taken off), in minor units, and how many transactions.
func cardSpent(s *store.Store, cardID, from, to string) (int64, int, error) {
	var total int64
	var n int
	err := s.DB().QueryRow(`SELECT COALESCE(-SUM(amount),0), COUNT(*) FROM transactions WHERE deleted=0 AND card_id=? AND transfer_id='' AND date>=? AND date<=?`, cardID, from, to).Scan(&total, &n)
	return total, n, err
}

type statementOut struct {
	From  string  `json:"from"`
	To    string  `json:"to"`
	Due   string  `json:"due,omitempty"`
	Spent float64 `json:"spent"`
	Count int     `json:"count"`
	Paid  *bool   `json:"paid,omitempty"`
}

func listCards(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		IncludeArchived bool `json:"include_archived"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	cards, err := s.Cards()
	if err != nil {
		return nil, err
	}
	accs, _ := s.Accounts()
	accName, accCur := map[string]string{}, map[string]string{}
	for _, x := range accs {
		accName[x.ID], accCur[x.ID] = x.Name, x.Currency
	}
	now := today()
	out := []map[string]any{}
	for _, c := range cards {
		if c.Archived && !a.IncludeArchived {
			continue
		}
		cf, ct := statementOf(now, c.CloseDay)
		lf, lt := statementOf(dayBefore(cf), c.CloseDay)
		cs, cn, err := cardSpent(s, c.ID, cf, ct)
		if err != nil {
			return nil, err
		}
		ls, ln, err := cardSpent(s, c.ID, lf, lt)
		if err != nil {
			return nil, err
		}
		owedFrom := "0000-00-00"
		if c.PaidUntil != "" {
			t, _ := time.ParseInLocation(ymd, c.PaidUntil, time.Local)
			owedFrom = t.AddDate(0, 0, 1).Format(ymd)
		}
		owed, _, err := cardSpent(s, c.ID, owedFrom, "9999-12-31")
		if err != nil {
			return nil, err
		}
		paid := c.PaidUntil != "" && lt <= c.PaidUntil
		row := map[string]any{
			"id": c.ID, "name": c.Name, "account": accName[c.AccountID], "currency": accCur[c.AccountID],
			"close_day": c.CloseDay, "due_day": c.DueDay, "archived": c.Archived,
			"current_statement": statementOut{From: cf, To: ct, Spent: toMajor(cs), Count: cn},
			"last_statement":    statementOut{From: lf, To: lt, Due: dueOf(lt, c.DueDay), Spent: toMajor(ls), Count: ln, Paid: &paid},
			"owed":              toMajor(owed), "paid_until": c.PaidUntil,
		}
		if c.CreditLimit > 0 {
			row["credit_limit"] = toMajor(c.CreditLimit)
			row["limit_used_percent"] = float64(max(owed, 0)*1000/c.CreditLimit) / 10
		}
		out = append(out, row)
	}
	return map[string]any{"today": now, "cards": out}, nil
}

func resolveCard(s *store.Store, ref string) (store.Card, error) {
	ref = strings.TrimSpace(ref)
	cards, err := s.Cards()
	if err != nil {
		return store.Card{}, err
	}
	var names []string
	for _, c := range cards {
		if c.ID == ref || strings.EqualFold(c.Name, ref) {
			return c, nil
		}
		names = append(names, c.Name)
	}
	if len(names) == 0 {
		return store.Card{}, fmt.Errorf("no credit cards yet; add one with create_card")
	}
	return store.Card{}, fmt.Errorf("no card named %q; available: %s", ref, strings.Join(names, ", "))
}

func createCard(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		Name     string   `json:"name"`
		Account  string   `json:"account"`
		CloseDay int      `json:"close_day"`
		DueDay   int      `json:"due_day"`
		Limit    *float64 `json:"limit"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	if strings.TrimSpace(a.Name) == "" {
		return nil, fmt.Errorf("name is required")
	}
	if a.CloseDay < 1 || a.CloseDay > 31 || a.DueDay < 1 || a.DueDay > 31 {
		return nil, fmt.Errorf("close_day and due_day are 1 to 31")
	}
	accID := ""
	if a.Account != "" {
		id, err := resolve(s, "accounts", a.Account)
		if err != nil {
			return nil, err
		}
		accID = id
	} else {
		as, _ := s.Accounts()
		for _, x := range as {
			if x.Type != store.AccountStock && !x.Archived {
				accID = x.ID
				break
			}
		}
	}
	if accID == "" {
		return nil, fmt.Errorf("no account to use the card from; create one first")
	}
	cards, _ := s.Cards()
	// older statements count as paid, and the last one too once its due date has passed
	now := today()
	cf, _ := statementOf(now, a.CloseDay)
	lf, lt := statementOf(dayBefore(cf), a.CloseDay)
	paidUntil := dayBefore(lf)
	if now > dueOf(lt, a.DueDay) {
		paidUntil = lt
	}
	c := store.Card{ID: store.NewID(), Name: strings.TrimSpace(a.Name), AccountID: accID, Color: "#1c9ad6", CloseDay: a.CloseDay, DueDay: a.DueDay, PaidUntil: paidUntil, Sort: len(cards)}
	if a.Limit != nil {
		c.CreditLimit = toMinor(*a.Limit)
	}
	if _, err := s.Put("cards", c.ID, c.Data(), false); err != nil {
		return nil, err
	}
	return c, nil
}

func markCardPaid(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		Card string `json:"card"`
		Paid *bool  `json:"paid"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	c, err := resolveCard(s, a.Card)
	if err != nil {
		return nil, err
	}
	cf, _ := statementOf(today(), c.CloseDay)
	lf, lt := statementOf(dayBefore(cf), c.CloseDay)
	if a.Paid == nil || *a.Paid {
		c.PaidUntil = lt
	} else {
		c.PaidUntil = dayBefore(lf)
	}
	if _, err := s.Put("cards", c.ID, c.Data(), false); err != nil {
		return nil, err
	}
	spent, _, _ := cardSpent(s, c.ID, lf, lt)
	return map[string]any{"card": c.Name, "statement": statementOut{From: lf, To: lt, Due: dueOf(lt, c.DueDay), Spent: toMajor(spent)}, "paid": a.Paid == nil || *a.Paid}, nil
}
