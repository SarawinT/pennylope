package store

import (
	"database/sql"
	"strings"
)

// Account types.
const (
	AccountSaving = "saving" // everyday money: income and expenses
	AccountStock  = "stock"  // holds stocks
)

type Account struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Currency string `json:"currency"`
	Archived bool   `json:"archived"`
	Sort     int64  `json:"sort"`
	Type     string `json:"type"`    // AccountSaving or AccountStock
	Balance  int64  `json:"balance"` // minor units
}

type Category struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Type      string `json:"type"` // income | expense
	Icon      string `json:"icon"`
	Color     string `json:"color"`
	ParentID  string `json:"parent_id"`  // "" for a top-level category
	AccountID string `json:"account_id"` // each account has its own categories
}

type Budget struct {
	ID         string `json:"id"`
	CategoryID string `json:"category_id"`
	Amount     int64  `json:"amount"`
}

type Transaction struct {
	ID            string `json:"id"`
	Date          string `json:"date"`
	Amount        int64  `json:"amount"`
	AccountID     string `json:"account_id"`
	CategoryID    string `json:"category_id"`
	Note          string `json:"note"`
	ExcludeReport bool   `json:"exclude_report"`
	CreatedAt     int64  `json:"-"`           // ms; 0 = keep the stored value (or now, for a new row)
	TransferID    string `json:"transfer_id"` // both legs of a transfer share it; "" for income/expense
	// A trade in a stock account: Quantity units of Symbol at Price each (major units).
	Symbol   string  `json:"symbol"`
	Quantity float64 `json:"quantity"`
	Price    float64 `json:"price"`
	// StockSet makes Data write the stock fields even when they are empty (to clear them);
	// otherwise empty ones are left out, so the stored values stay.
	StockSet bool `json:"-"`
	// CardID: paid with this credit card ("" = not). CardSet makes Data write it even when empty (to clear it).
	CardID   string `json:"card_id,omitempty"`
	CardSet  bool   `json:"-"`
	Card     string `json:"card,omitempty"`
	Account  string `json:"account"`
	Category string `json:"category"`
	Currency string `json:"currency"`
}

func (t Transaction) Data() map[string]any {
	d := map[string]any{
		"date": t.Date, "amount": t.Amount, "account_id": t.AccountID, "category_id": t.CategoryID,
		"note": t.Note, "exclude_report": t.ExcludeReport, "created_at": t.CreatedAt, "transfer_id": t.TransferID,
	}
	if t.StockSet || t.Symbol != "" || t.Quantity != 0 || t.Price != 0 {
		d["symbol"], d["quantity"], d["price"] = t.Symbol, t.Quantity, t.Price
	}
	if t.CardSet || t.CardID != "" {
		d["card_id"] = t.CardID
	}
	return d
}

func (a Account) Data() map[string]any {
	return map[string]any{"name": a.Name, "currency": a.Currency, "archived": a.Archived, "sort": a.Sort, "type": a.Type}
}

func (c Category) Data() map[string]any {
	return map[string]any{"name": c.Name, "type": c.Type, "icon": c.Icon, "color": c.Color, "parent_id": c.ParentID, "account_id": c.AccountID}
}

func (b Budget) Data() map[string]any {
	return map[string]any{"category_id": b.CategoryID, "amount": b.Amount}
}

// Accounts lists live accounts with their balances.
func (s *Store) Accounts() ([]Account, error) {
	rows, err := s.db.Query(`
SELECT a.id, a.name, a.currency, a.archived, a.sort, a.type,
  COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.account_id=a.id AND t.deleted=0),0)
FROM accounts a WHERE a.deleted=0 ORDER BY a.sort, a.name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Account
	for rows.Next() {
		var a Account
		if err := rows.Scan(&a.ID, &a.Name, &a.Currency, &a.Archived, &a.Sort, &a.Type, &a.Balance); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Store) Categories() ([]Category, error) {
	rows, err := s.db.Query(`SELECT id, name, type, icon, color, parent_id, account_id FROM categories WHERE deleted=0 ORDER BY type, name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Category
	for rows.Next() {
		var c Category
		if err := rows.Scan(&c.ID, &c.Name, &c.Type, &c.Icon, &c.Color, &c.ParentID, &c.AccountID); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Store) Budgets() ([]Budget, error) {
	rows, err := s.db.Query(`SELECT id, category_id, amount FROM budgets WHERE deleted=0`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Budget
	for rows.Next() {
		var b Budget
		if err := rows.Scan(&b.ID, &b.CategoryID, &b.Amount); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

// TxFilter selects transactions. Empty fields are ignored.
type TxFilter struct {
	From, To    string // inclusive YYYY-MM-DD
	AccountIDs  []string
	CategoryIDs []string
	Query       string // substring of note or category name
	Type        string // income | expense (transfers left out) | transfer
	MinAbs      *int64 // on |amount|, minor units
	MaxAbs      *int64
	Currency    string
	OnlyReport  bool // drop exclude_report rows
	CardIDs     []string
	Limit       int
	Offset      int
	ID          string
}

func (f TxFilter) where() (string, []any) {
	w := []string{"t.deleted=0"}
	var args []any
	if f.ID != "" {
		w = append(w, "t.id=?")
		args = append(args, f.ID)
	}
	if f.From != "" {
		w = append(w, "t.date>=?")
		args = append(args, f.From)
	}
	if f.To != "" {
		w = append(w, "t.date<=?")
		args = append(args, f.To)
	}
	if len(f.AccountIDs) > 0 {
		w = append(w, "t.account_id IN ("+placeholders(len(f.AccountIDs))+")")
		for _, v := range f.AccountIDs {
			args = append(args, v)
		}
	}
	if len(f.CategoryIDs) > 0 {
		w = append(w, "t.category_id IN ("+placeholders(len(f.CategoryIDs))+")")
		for _, v := range f.CategoryIDs {
			args = append(args, v)
		}
	}
	if len(f.CardIDs) > 0 {
		w = append(w, "t.card_id IN ("+placeholders(len(f.CardIDs))+")")
		for _, v := range f.CardIDs {
			args = append(args, v)
		}
	}
	if f.Query != "" {
		w = append(w, "(t.note LIKE ? OR c.name LIKE ? OR p.name LIKE ? OR t.symbol LIKE ?)")
		q := "%" + f.Query + "%"
		args = append(args, q, q, q, q)
	}
	switch f.Type {
	case "income":
		w = append(w, "t.amount>0 AND t.transfer_id=''")
	case "expense":
		w = append(w, "t.amount<0 AND t.transfer_id=''")
	case "transfer":
		w = append(w, "t.transfer_id!=''")
	}
	if f.MinAbs != nil {
		w = append(w, "ABS(t.amount)>=?")
		args = append(args, *f.MinAbs)
	}
	if f.MaxAbs != nil {
		w = append(w, "ABS(t.amount)<=?")
		args = append(args, *f.MaxAbs)
	}
	if f.Currency != "" {
		w = append(w, "a.currency=?")
		args = append(args, f.Currency)
	}
	if f.OnlyReport {
		w = append(w, "t.exclude_report=0 AND t.transfer_id=''")
	}
	return strings.Join(w, " AND "), args
}

const txFrom = ` FROM transactions t LEFT JOIN accounts a ON a.id=t.account_id LEFT JOIN categories c ON c.id=t.category_id
  LEFT JOIN categories p ON p.id=c.parent_id AND p.deleted=0 LEFT JOIN cards k ON k.id=t.card_id AND t.card_id!='' `

// Transactions returns matching transactions (newest first) and the total match count.
func (s *Store) Transactions(f TxFilter) ([]Transaction, int, error) {
	where, args := f.where()
	var total int
	if err := s.db.QueryRow(`SELECT COUNT(*)`+txFrom+`WHERE `+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	if f.Limit <= 0 {
		f.Limit = 50
	}
	rows, err := s.db.Query(`SELECT t.id, t.date, t.amount, t.account_id, t.category_id, t.note, t.exclude_report, t.transfer_id, t.symbol, t.quantity, t.price, t.card_id,
  COALESCE(a.name,''), COALESCE(c.name,''), COALESCE(a.currency,''), COALESCE(k.name,'')`+txFrom+`WHERE `+where+
		` ORDER BY t.date DESC, t.created_at DESC LIMIT ? OFFSET ?`, append(args, f.Limit, f.Offset)...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var out []Transaction
	for rows.Next() {
		var t Transaction
		if err := rows.Scan(&t.ID, &t.Date, &t.Amount, &t.AccountID, &t.CategoryID, &t.Note, &t.ExcludeReport, &t.TransferID, &t.Symbol, &t.Quantity, &t.Price, &t.CardID, &t.Account, &t.Category, &t.Currency, &t.Card); err != nil {
			return nil, 0, err
		}
		out = append(out, t)
	}
	return out, total, rows.Err()
}

// SummaryRow aggregates transactions for one group key and currency.
type SummaryRow struct {
	Key      string `json:"key"`
	Currency string `json:"currency"`
	Income   int64  `json:"income"`
	Expense  int64  `json:"expense"` // negative
	Count    int64  `json:"count"`
}

// Summary groups matching transactions by category, month, day, account or type.
// Rows flagged exclude_report are always left out.
func (s *Store) Summary(f TxFilter, groupBy string) ([]SummaryRow, error) {
	f.OnlyReport = true
	key := map[string]string{
		"category":    "COALESCE(c.name,'(none)')",
		"group":       "COALESCE(p.name, c.name, '(none)')",
		"category_id": "COALESCE(c.id,'')",
		"month":       PeriodSQL("t.date", s.MonthStartDay()),
		"year":        "substr(t.date,1,4)",
		"day":         "t.date",
		"account":     "COALESCE(a.name,'(none)')",
		"all":         "'total'",
	}[groupBy]
	if key == "" {
		key = "'total'"
	}
	where, args := f.where()
	rows, err := s.db.Query(`SELECT `+key+` AS k, COALESCE(a.currency,''),
  SUM(CASE WHEN t.amount>0 THEN t.amount ELSE 0 END), SUM(CASE WHEN t.amount<0 THEN t.amount ELSE 0 END), COUNT(*)`+
		txFrom+`WHERE `+where+` GROUP BY k, a.currency ORDER BY k`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []SummaryRow
	for rows.Next() {
		var r SummaryRow
		if err := rows.Scan(&r.Key, &r.Currency, &r.Income, &r.Expense, &r.Count); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func placeholders(n int) string {
	return strings.TrimSuffix(strings.Repeat("?,", n), ",")
}

// Lookup helpers -------------------------------------------------------------

// FindByName returns the id of a live record whose name matches (case-insensitive).
// FindCategory returns the id of the live category with this name in an account.
func (s *Store) FindCategory(name, accountID string) (string, error) {
	var id string
	err := s.db.QueryRow(`SELECT id FROM categories WHERE deleted=0 AND lower(name)=lower(?) AND account_id=? LIMIT 1`,
		strings.TrimSpace(name), accountID).Scan(&id)
	if err == sql.ErrNoRows {
		return "", nil
	}
	return id, err
}

func (s *Store) FindByName(table, name string) (string, error) {
	var id string
	err := s.db.QueryRow(`SELECT id FROM `+table+` WHERE deleted=0 AND lower(name)=lower(?) LIMIT 1`, strings.TrimSpace(name)).Scan(&id)
	if err == sql.ErrNoRows {
		return "", nil
	}
	return id, err
}

// Exists reports whether a live record with id exists in table.
func (s *Store) Exists(table, id string) (bool, error) {
	var n int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM `+table+` WHERE deleted=0 AND id=?`, id).Scan(&n)
	return n > 0, err
}

// CountWhere counts live transactions referencing an account or category.
func (s *Store) CountTx(col, id string) (int, error) {
	var n int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM transactions WHERE deleted=0 AND `+col+`=?`, id).Scan(&n)
	return n, err
}
