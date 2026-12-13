package tools

// Transfers between accounts. A transfer is two transactions that share a
// transfer_id: money leaving one account (negative) and arriving in another
// (positive). The legs have no category and are left out of income/expense
// reports, but count in both accounts' balances. When the accounts use
// different currencies, each leg carries its own amount.

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"

	"pennylope/internal/store"
)

func transferTools() []Tool {
	return []Tool{
		{Name: "add_transfer", Description: "Move money from one account to another (e.g. from a bank account to cash, or THB into a USD account). Balances change; income and expense reports don't. For accounts in different currencies pass to_amount, the amount that arrived.",
			InputSchema: obj(map[string]any{
				"from": str("Account the money leaves (name or id)"), "to": str("Account the money arrives in (name or id)"),
				"amount":    num("Amount that left, in the from account's currency (major units, positive)"),
				"to_amount": num("Amount that arrived, in the to account's currency. Required when the currencies differ; defaults to amount"),
				"date":      str("Date YYYY-MM-DD (default: today)"), "note": str("Free-text note"),
			}, "from", "to", "amount"), handler: addTransfer},
		{Name: "update_transfer", Description: "Change or delete a transfer. id is either leg's transaction id or the transfer_id. Only the fields you pass change.",
			InputSchema: obj(map[string]any{
				"id": str("Transaction id of either leg, or the transfer_id"), "from": str("New from account"), "to": str("New to account"),
				"amount": num("New amount that left"), "to_amount": num("New amount that arrived (needed when the currencies differ)"),
				"date": str(dateDesc), "note": str("Note"), "delete": boolean("Delete the transfer (both legs)"),
			}, "id"), handler: updateTransfer},
		{Name: "link_transfer", Description: "Turn two existing transactions into one transfer: an expense in one account and an income in another that are really the same money moving (e.g. 'Investment' out of a bank account and 'Mutual Fund' into a portfolio account). Their categories are dropped and they leave income/expense reports. Show the user the pair and get a yes before linking.",
			InputSchema: obj(map[string]any{"ids": map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "description": "The two transaction ids: one negative, one positive, in different accounts"}}, "ids"),
			handler:     linkTransfer},
	}
}

type transferArgs struct {
	ID       string   `json:"id"`
	From     *string  `json:"from"`
	To       *string  `json:"to"`
	Amount   *float64 `json:"amount"`
	ToAmount *float64 `json:"to_amount"`
	Date     *string  `json:"date"`
	Note     *string  `json:"note"`
	Delete   bool     `json:"delete"`
}

func accountByID(s *store.Store, id string) (store.Account, error) {
	as, err := s.Accounts()
	if err != nil {
		return store.Account{}, err
	}
	for _, a := range as {
		if a.ID == id {
			return a, nil
		}
	}
	return store.Account{}, fmt.Errorf("no account with id %q", id)
}

// transferOut describes a transfer as one record.
type transferOut struct {
	TransferID string  `json:"transfer_id"`
	Date       string  `json:"date"`
	From       string  `json:"from"`
	To         string  `json:"to"`
	Amount     float64 `json:"amount"`
	Currency   string  `json:"currency"`
	ToAmount   float64 `json:"to_amount"`
	ToCurrency string  `json:"to_currency"`
	Note       string  `json:"note,omitempty"`
	FromTxID   string  `json:"from_transaction_id"`
	ToTxID     string  `json:"to_transaction_id"`
}

func describeTransfer(s *store.Store, transferID string) (transferOut, error) {
	legs, err := s.TransferLegs(transferID)
	if err != nil {
		return transferOut{}, err
	}
	out, in, err := splitLegs(legs)
	if err != nil {
		return transferOut{}, err
	}
	return transferOut{transferID, out.Date, out.Account, in.Account, toMajor(-out.Amount), out.Currency, toMajor(in.Amount), in.Currency, out.Note, out.ID, in.ID}, nil
}

// splitLegs returns a transfer's outgoing and incoming legs.
func splitLegs(legs []store.Transaction) (out, in store.Transaction, err error) {
	if len(legs) != 2 {
		return out, in, fmt.Errorf("transfer has %d legs, expected 2", len(legs))
	}
	out, in = legs[0], legs[1]
	if out.Amount > in.Amount {
		out, in = in, out
	}
	return out, in, nil
}

// resolveTransfer finds a transfer by a leg's transaction id or by its transfer_id.
func resolveTransfer(s *store.Store, id string) (string, error) {
	id = strings.TrimSpace(id)
	if t, err := fetchTx(s, id); err == nil {
		if t.TransferID == "" {
			return "", fmt.Errorf("transaction %s is not a transfer", id)
		}
		return t.TransferID, nil
	}
	legs, err := s.TransferLegs(id)
	if err != nil {
		return "", err
	}
	if len(legs) == 0 {
		return "", fmt.Errorf("no transfer or transaction with id %q", id)
	}
	return id, nil
}

// buildLegs validates a transfer and returns its two legs (ids filled in by the caller).
func buildLegs(s *store.Store, fromID, toID string, amount, toAmount int64, date, note string, toAmountGiven bool) (out, in store.Transaction, err error) {
	if fromID == toID {
		return out, in, fmt.Errorf("from and to must be different accounts")
	}
	if amount <= 0 {
		return out, in, fmt.Errorf("amount must be more than 0")
	}
	if err := validDate(date); err != nil {
		return out, in, err
	}
	fa, err := accountByID(s, fromID)
	if err != nil {
		return out, in, err
	}
	ta, err := accountByID(s, toID)
	if err != nil {
		return out, in, err
	}
	if fa.Currency == ta.Currency && !toAmountGiven {
		toAmount = amount
	}
	if fa.Currency != ta.Currency && !toAmountGiven {
		return out, in, fmt.Errorf("%s is in %s and %s is in %s: pass to_amount, the amount that arrived in %s", fa.Name, fa.Currency, ta.Name, ta.Currency, ta.Currency)
	}
	if toAmount <= 0 {
		return out, in, fmt.Errorf("to_amount must be more than 0")
	}
	out = store.Transaction{Date: date, Amount: -amount, AccountID: fromID, Note: note, ExcludeReport: true}
	in = store.Transaction{Date: date, Amount: toAmount, AccountID: toID, Note: note, ExcludeReport: true}
	return out, in, nil
}

func addTransfer(s *store.Store, raw json.RawMessage) (any, error) {
	var a transferArgs
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	if a.ID != "" || a.Delete {
		return nil, fmt.Errorf("id and delete are for update_transfer")
	}
	if a.From == nil || a.To == nil || a.Amount == nil {
		return nil, fmt.Errorf("from, to and amount are required")
	}
	fromID, err := resolve(s, "accounts", *a.From)
	if err != nil {
		return nil, err
	}
	toID, err := resolve(s, "accounts", *a.To)
	if err != nil {
		return nil, err
	}
	date, note := today(), ""
	if a.Date != nil {
		date = *a.Date
	}
	if a.Note != nil {
		note = strings.TrimSpace(*a.Note)
	}
	toAmount := int64(0)
	if a.ToAmount != nil {
		toAmount = toMinor(math.Abs(*a.ToAmount))
	}
	out, in, err := buildLegs(s, fromID, toID, toMinor(math.Abs(*a.Amount)), toAmount, date, note, a.ToAmount != nil)
	if err != nil {
		return nil, err
	}
	tid := store.NewID()
	out.TransferID, in.TransferID = tid, tid
	if err := s.PutMany([]store.Change{
		{Table: "transactions", ID: store.NewID(), Data: out.Data()},
		{Table: "transactions", ID: store.NewID(), Data: in.Data()},
	}); err != nil {
		return nil, err
	}
	return describeTransfer(s, tid)
}

func updateTransfer(s *store.Store, raw json.RawMessage) (any, error) {
	var a transferArgs
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	tid, err := resolveTransfer(s, a.ID)
	if err != nil {
		return nil, err
	}
	legs, err := s.TransferLegs(tid)
	if err != nil {
		return nil, err
	}
	if a.Delete {
		before, _ := describeTransfer(s, tid)
		var changes []store.Change
		for _, l := range legs {
			changes = append(changes, store.Change{Table: "transactions", ID: l.ID, Deleted: true, Data: l.Data()})
		}
		return map[string]any{"deleted": before}, s.PutMany(changes)
	}
	out, in, err := splitLegs(legs)
	if err != nil {
		return nil, err
	}
	fromID, toID := out.AccountID, in.AccountID
	if a.From != nil {
		if fromID, err = resolve(s, "accounts", *a.From); err != nil {
			return nil, err
		}
	}
	if a.To != nil {
		if toID, err = resolve(s, "accounts", *a.To); err != nil {
			return nil, err
		}
	}
	amount, toAmount, date, note := -out.Amount, in.Amount, out.Date, out.Note
	if a.Amount != nil {
		amount = toMinor(math.Abs(*a.Amount))
	}
	toGiven := a.ToAmount != nil
	if toGiven {
		toAmount = toMinor(math.Abs(*a.ToAmount))
	} else {
		// Across currencies, keep the arrived amount only when neither the amount
		// nor either side's currency changed; otherwise buildLegs asks for to_amount.
		// In one currency it simply follows amount.
		fa, _ := accountByID(s, fromID)
		ta, _ := accountByID(s, toID)
		toGiven = fa.Currency != ta.Currency && fa.Currency == out.Currency && ta.Currency == in.Currency && a.Amount == nil
	}
	if a.Date != nil {
		date = *a.Date
	}
	if a.Note != nil {
		note = strings.TrimSpace(*a.Note)
	}
	nOut, nIn, err := buildLegs(s, fromID, toID, amount, toAmount, date, note, toGiven)
	if err != nil {
		return nil, err
	}
	nOut.TransferID, nIn.TransferID = tid, tid
	nOut.CreatedAt, nIn.CreatedAt = out.CreatedAt, in.CreatedAt
	if err := s.PutMany([]store.Change{
		{Table: "transactions", ID: out.ID, Data: nOut.Data()},
		{Table: "transactions", ID: in.ID, Data: nIn.Data()},
	}); err != nil {
		return nil, err
	}
	return describeTransfer(s, tid)
}

func linkTransfer(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		IDs []string `json:"ids"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	if len(a.IDs) != 2 {
		return nil, fmt.Errorf("give exactly two transaction ids")
	}
	var legs []store.Transaction
	for _, id := range a.IDs {
		t, err := fetchTx(s, id)
		if err != nil {
			return nil, err
		}
		if t.TransferID != "" {
			return nil, fmt.Errorf("transaction %s is already part of a transfer", id)
		}
		legs = append(legs, t)
	}
	out, in, _ := splitLegs(legs)
	if out.Amount >= 0 || in.Amount <= 0 {
		return nil, fmt.Errorf("a transfer needs one negative (money out) and one positive (money in) transaction")
	}
	if out.AccountID == in.AccountID {
		return nil, fmt.Errorf("both transactions are in %s; a transfer moves money between two accounts", out.Account)
	}
	tid := store.NewID()
	var changes []store.Change
	for _, l := range []store.Transaction{out, in} {
		l.TransferID, l.CategoryID, l.ExcludeReport = tid, "", true
		changes = append(changes, store.Change{Table: "transactions", ID: l.ID, Data: l.Data()})
	}
	if err := s.PutMany(changes); err != nil {
		return nil, err
	}
	res, err := describeTransfer(s, tid)
	if err != nil {
		return nil, err
	}
	m := map[string]any{"linked": res}
	if out.Currency == in.Currency && -out.Amount != in.Amount {
		m["note"] = fmt.Sprintf("the amounts differ by %.2f %s (a fee?); both legs were kept as they were", toMajor(-out.Amount-in.Amount), out.Currency)
	}
	return m, nil
}
