package store

import (
	"database/sql"
	"errors"
	"strings"
)

// Card is a credit card used from an account. Transactions paid with it carry its id in card_id;
// the money still leaves the account when the transaction is added.
type Card struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	AccountID   string `json:"account_id"`
	Color       string `json:"color,omitempty"`
	CloseDay    int    `json:"close_day"`    // the statement closes on this day of the month (later days: the month's last day)
	DueDay      int    `json:"due_day"`      // payment is due on the next such day after the statement closes
	CreditLimit int64  `json:"credit_limit"` // minor units of the account's currency; 0 = none set
	PaidUntil   string `json:"paid_until"`   // last day of the newest statement marked paid
	Archived    bool   `json:"archived"`
	Sort        int    `json:"sort"`
}

func (c Card) Data() map[string]any {
	return map[string]any{"name": c.Name, "account_id": c.AccountID, "color": c.Color, "close_day": c.CloseDay, "due_day": c.DueDay,
		"credit_limit": c.CreditLimit, "paid_until": c.PaidUntil, "archived": c.Archived, "sort": c.Sort}
}

// Cards lists live cards in display order.
func (s *Store) Cards() ([]Card, error) {
	rows, err := s.db.Query(`SELECT id, name, account_id, color, close_day, due_day, credit_limit, paid_until, archived, sort FROM cards WHERE deleted=0 ORDER BY archived, sort, name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Card
	for rows.Next() {
		var c Card
		if err := rows.Scan(&c.ID, &c.Name, &c.AccountID, &c.Color, &c.CloseDay, &c.DueDay, &c.CreditLimit, &c.PaidUntil, &c.Archived, &c.Sort); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// CardByName finds a live card by name, case ignored; ("", nil) when there is none.
func (s *Store) CardByName(name string) (string, error) {
	var id string
	err := s.db.QueryRow(`SELECT id FROM cards WHERE deleted=0 AND lower(name)=lower(?) LIMIT 1`, strings.TrimSpace(name)).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return id, err
}
