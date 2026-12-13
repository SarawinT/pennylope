package store

import (
	"database/sql"
	"errors"
	"strings"
)

// Goal modes: how a goal's progress is measured.
const (
	GoalSaved   = "saved"   // the sum of its entries: money set aside inside the account, not moved
	GoalAccount = "account" // the account's whole balance (an account kept for this goal)
)

// Goal is a savings goal kept in one account (target in that account's currency).
type Goal struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Icon      string `json:"icon"`
	Color     string `json:"color"`
	AccountID string `json:"account_id"`
	Mode      string `json:"mode"`
	Target    int64  `json:"target"`   // minor units
	Deadline  string `json:"deadline"` // YYYY-MM-DD or ""
	Archived  bool   `json:"archived"`
	Sort      int64  `json:"sort"`
}

func (g Goal) Data() map[string]any {
	return map[string]any{"name": g.Name, "icon": g.Icon, "color": g.Color, "account_id": g.AccountID, "mode": g.Mode,
		"target": g.Target, "deadline": g.Deadline, "archived": g.Archived, "sort": g.Sort}
}

// GoalEntry adds money to a saved-mode goal (amount > 0) or takes it out (< 0).
type GoalEntry struct {
	ID     string `json:"id"`
	GoalID string `json:"goal_id"`
	Date   string `json:"date"`
	Amount int64  `json:"amount"`
	Note   string `json:"note"`
}

func (e GoalEntry) Data() map[string]any {
	return map[string]any{"goal_id": e.GoalID, "date": e.Date, "amount": e.Amount, "note": e.Note}
}

// Goals lists live goals in display order.
func (s *Store) Goals() ([]Goal, error) {
	rows, err := s.db.Query(`SELECT id, name, icon, color, account_id, mode, target, deadline, archived, sort FROM goals WHERE deleted=0 ORDER BY archived, sort, name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Goal
	for rows.Next() {
		var g Goal
		if err := rows.Scan(&g.ID, &g.Name, &g.Icon, &g.Color, &g.AccountID, &g.Mode, &g.Target, &g.Deadline, &g.Archived, &g.Sort); err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

// GoalEntries lists a goal's live entries, newest first (all goals when goalID is "").
func (s *Store) GoalEntries(goalID string) ([]GoalEntry, error) {
	q, args := `SELECT id, goal_id, date, amount, note FROM goal_entries WHERE deleted=0`, []any{}
	if goalID != "" {
		q += ` AND goal_id=?`
		args = append(args, goalID)
	}
	rows, err := s.db.Query(q+` ORDER BY date DESC, updated_at DESC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []GoalEntry
	for rows.Next() {
		var e GoalEntry
		if err := rows.Scan(&e.ID, &e.GoalID, &e.Date, &e.Amount, &e.Note); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// FindGoal returns the id of the live goal with this name (case-insensitive), or "".
func (s *Store) FindGoal(name string) (string, error) {
	var id string
	err := s.db.QueryRow(`SELECT id FROM goals WHERE deleted=0 AND lower(name)=lower(?) LIMIT 1`, strings.TrimSpace(name)).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return id, err
}

// TransferLegs returns the live legs of a transfer (normally two).
func (s *Store) TransferLegs(transferID string) ([]Transaction, error) {
	ids := []string{}
	rows, err := s.db.Query(`SELECT id FROM transactions WHERE deleted=0 AND transfer_id=? ORDER BY amount`, transferID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		ids = append(ids, id)
	}
	rows.Close()
	var out []Transaction
	for _, id := range ids {
		txs, _, err := s.Transactions(TxFilter{ID: id, Limit: 1})
		if err != nil {
			return nil, err
		}
		out = append(out, txs...)
	}
	return out, nil
}
