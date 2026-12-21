// Package tools defines the operations exposed to AI assistants (over MCP)
// and to scripts (over REST at /api/tools/{name}). Amounts are decimal major
// units (e.g. 123.50 THB); internally they are stored as integer minor units.
package tools

import (
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
	"time"

	"pennylope/internal/store"
)

type Tool struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
	ReadOnly    bool           `json:"-"`
	handler     func(s *store.Store, raw json.RawMessage) (any, error)
}

func obj(props map[string]any, required ...string) map[string]any {
	m := map[string]any{"type": "object", "properties": props, "additionalProperties": false}
	if len(required) > 0 {
		m["required"] = required
	}
	return m
}
func str(desc string) map[string]any { return map[string]any{"type": "string", "description": desc} }
func num(desc string) map[string]any { return map[string]any{"type": "number", "description": desc} }
func boolean(desc string) map[string]any {
	return map[string]any{"type": "boolean", "description": desc}
}
func enum(desc string, vals ...string) map[string]any {
	return map[string]any{"type": "string", "enum": vals, "description": desc}
}

var dateDesc = "Date YYYY-MM-DD"

var accountTypeArg = enum("Account type: saving (everyday income and expenses, the default) or stock (holds stocks)", store.AccountSaving, store.AccountStock)

// accountType checks an account type argument; "" stays "" (keep / default).
func accountType(t string) (string, error) {
	t = strings.ToLower(strings.TrimSpace(t))
	switch t {
	case "", store.AccountSaving, store.AccountStock:
		return t, nil
	}
	return "", fmt.Errorf("account type must be %q or %q", store.AccountSaving, store.AccountStock)
}

func txProps() map[string]any {
	return map[string]any{
		"date":           str("Date YYYY-MM-DD (default: today)"),
		"amount":         num("Amount in major units, e.g. 120.50. Positive; sign comes from type or the category. A negative value means expense."),
		"type":           enum("expense or income (default: the category's type)", "expense", "income"),
		"category":       str("Category name or id"),
		"account":        str("Account name or id (default: the first account)"),
		"note":           str("Free-text note"),
		"exclude_report": boolean("Exclude from income/expense reports (still counts in balance)"),
		"symbol":         str("Stock accounts: the stock or fund symbol, e.g. NVDA. Empty string clears the stock fields"),
		"quantity":       num("Stock accounts: number of shares or units (may be fractional)"),
		"price":          num("Stock accounts: price per share in the account's currency (buy price for income, sell price for expense)"),
		"card":           str("Paid with this credit card (name or id, see list_cards); empty string clears it. The money still leaves the account"),
	}
}

// All returns every tool, in a stable order.
func All() []Tool {
	list := []Tool{
		{Name: "list_accounts", ReadOnly: true, Description: "List accounts (wallets) with currency and current balance.",
			InputSchema: obj(map[string]any{}), handler: listAccounts},
		{Name: "list_categories", ReadOnly: true, Description: "List categories with type (income/expense), icon, parent group and account. Each account has its own category list. Categories can be grouped one level deep (e.g. Food & Beverage > Meal); filtering by a parent includes its children.",
			InputSchema: obj(map[string]any{"type": enum("Filter by type", "expense", "income"), "account": str("Only this account's categories (name or id)")}), handler: listCategories},
		{Name: "search_transactions", ReadOnly: true, Description: "Find transactions, newest first. All filters optional. Returns total match count and a page of results.",
			InputSchema: obj(map[string]any{
				"from": str("Start date inclusive, " + dateDesc), "to": str("End date inclusive, " + dateDesc),
				"account":    str("Account name or id"),
				"category":   map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "description": "Category names or ids"},
				"query":      str("Text to match in note or category name"),
				"type":       enum("Only income, only expense, or only transfers between accounts (income and expense leave transfers out)", "expense", "income", "transfer"),
				"min_amount": num("Minimum absolute amount"), "max_amount": num("Maximum absolute amount"),
				"card":  str("Only transactions paid with this credit card (name or id)"),
				"limit": num("Max results (default 50, max 500)"), "offset": num("Skip this many results"),
			}), handler: searchTransactions},
		{Name: "add_transaction", Description: "Record one income or expense. For money moved between two accounts use add_transfer instead.",
			InputSchema: obj(txProps(), "amount", "category"), handler: addTransaction},
		{Name: "add_transactions", Description: "Record several transactions at once.",
			InputSchema: obj(map[string]any{"transactions": map[string]any{"type": "array", "items": obj(txProps(), "amount", "category")}}, "transactions"),
			handler:     addTransactions},
		{Name: "update_transaction", Description: "Change fields of one or more transactions (give id or ids). Only the fields you pass change. Transfers are changed with update_transfer.",
			InputSchema: func() map[string]any {
				p := txProps()
				p["id"] = str("Transaction id")
				p["ids"] = map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "description": "Several transaction ids to change the same way"}
				return obj(p)
			}(), handler: updateTransaction},
		{Name: "delete_transaction", Description: "Delete one or more transactions by id. Deleting one leg of a transfer deletes the whole transfer.",
			InputSchema: obj(map[string]any{"id": str("Transaction id"), "ids": map[string]any{"type": "array", "items": map[string]any{"type": "string"}}}),
			handler:     deleteTransaction},
		{Name: "get_summary", ReadOnly: true, Description: "Totals of income, expense and net, grouped by category, month, year, day, account or all. Excludes rows flagged exclude_report and transfers between accounts. Amounts are per currency. group_by month follows the month start day (see get_settings); to total one month, pass that month's from/to dates.",
			InputSchema: obj(map[string]any{
				"from": str("Start date inclusive, " + dateDesc), "to": str("End date inclusive, " + dateDesc),
				"group_by": enum("Grouping (default category). category_group rolls child categories up into their parent group", "category", "category_group", "month", "year", "day", "account", "all"),
				"type":     enum("Only income or only expense", "expense", "income"),
				"account":  str("Account name or id"),
				"category": map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "description": "Category names or ids"},
				"currency": str("Currency code, e.g. THB"),
			}), handler: getSummary},
		{Name: "list_budgets", ReadOnly: true, Description: "Monthly budgets per category with amount spent in a month. Months follow the month start day (see get_settings); the result gives the period's from/to dates.",
			InputSchema: obj(map[string]any{"month": str("Month YYYY-MM (default: current month)")}), handler: listBudgets},
		{Name: "get_settings", ReadOnly: true, Description: "App settings: month_start_day (the day each budgeting month starts; with 25, 25 Nov - 24 Dec is December), week_start (sunday or monday), and the current month's and week's date ranges.",
			InputSchema: obj(map[string]any{}), handler: getSettings},
		{Name: "update_settings", Description: "Change app settings: month_start_day 1-28 (1 = calendar months) and/or week_start (sunday or monday).",
			InputSchema: obj(map[string]any{"month_start_day": num("Day of the month a month starts on, 1-28"), "week_start": enum("The day a week starts on", "sunday", "monday")}), handler: updateSettings},
		{Name: "set_budget", Description: "Set the monthly budget for an expense category. Amount 0 removes it.",
			InputSchema: obj(map[string]any{"category": str("Category name or id"), "account": str("Account the category belongs to (needed if the name exists in several accounts)"), "amount": num("Monthly budget in major units")}, "category", "amount"),
			handler:     setBudget},
		{Name: "create_category", Description: "Create a category.",
			InputSchema: obj(map[string]any{"name": str("Name"), "type": enum("Type", "expense", "income"), "icon": str("Emoji icon"), "color": str("Hex color like #e8743b"),
				"parent":  str("Optional parent group (a top-level category of the same type and account), e.g. Food & Beverage"),
				"account": str("Account this category belongs to (default: the first account). Each account has its own categories")}, "name", "type"),
			handler: createCategory},
		{Name: "update_category", Description: "Rename/restyle a category, move it into or out of a parent group, delete it, or merge it into another (moves its transactions, then deletes it).",
			InputSchema: obj(map[string]any{
				"category": str("Category name or id"), "account": str("Account the category belongs to (needed if the name exists in several accounts)"),
				"name": str("New name"), "type": enum("New type", "expense", "income"),
				"icon": str("Emoji icon"), "color": str("Hex color"), "merge_into": str("Move all transactions to this category and delete this one"),
				"parent": str("Put this category inside a parent group (name or id); empty string makes it top-level"),
				"delete": boolean("Delete (only allowed when it has no transactions)"),
			}, "category"), handler: updateCategory},
		{Name: "create_account", Description: "Create an account (wallet), optionally with an opening balance.",
			InputSchema: obj(map[string]any{"name": str("Name"), "currency": str("Currency code (default THB)"), "initial_balance": num("Opening balance"),
				"type":                 accountTypeArg,
				"copy_categories_from": str("Start with a copy of this account's categories (ask the user which account; each account has its own categories)")}, "name"),
			handler: createAccount},
		{Name: "update_account", Description: "Rename, archive, or change the currency or type of an account.",
			InputSchema: obj(map[string]any{"account": str("Account name or id"), "name": str("New name"), "currency": str("Currency code"), "type": accountTypeArg, "archived": boolean("Archived")}, "account"),
			handler:     updateAccount},
		{Name: "adjust_balance", Description: "Set an account's balance to what it really is now: adds one transaction for the difference (note \"Adjust Balance\", category Other Income or Other Expense) that's left out of income/expense reports. Nothing is added when the balance already matches.",
			InputSchema: obj(map[string]any{"account": str("Account name or id"), "balance": num("The account's real balance now, in its currency (major units)"), "date": str("Date of the adjustment, YYYY-MM-DD (default today)")}, "account", "balance"),
			handler:     adjustBalance},
	}
	list = append(list, transferTools()...)
	list = append(list, cardTools()...)
	return append(list, goalTools()...)
}

// Call runs a tool by name with JSON arguments.
func Call(s *store.Store, name string, args json.RawMessage) (any, error) {
	for _, t := range All() {
		if t.Name == name {
			if len(args) == 0 || string(args) == "null" {
				args = json.RawMessage("{}")
			}
			return t.handler(s, args)
		}
	}
	return nil, fmt.Errorf("unknown tool %q", name)
}

func decode(raw json.RawMessage, v any) error {
	dec := json.NewDecoder(strings.NewReader(string(raw)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return fmt.Errorf("invalid arguments: %w", err)
	}
	return nil
}

func toMinor(f float64) int64 { return int64(math.Round(f * 100)) }
func toMajor(m int64) float64 { return float64(m) / 100 }
func today() string           { return time.Now().Format("2006-01-02") }
func validDate(d string) error {
	if _, err := time.Parse("2006-01-02", d); err != nil {
		return fmt.Errorf("date %q must be YYYY-MM-DD", d)
	}
	return nil
}

// resolve finds a live record by id or case-insensitive name.
func resolve(s *store.Store, table, ref string) (string, error) {
	kind := map[string]string{"accounts": "account", "categories": "category"}[table]
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return "", fmt.Errorf("empty %s", kind)
	}
	if ok, err := s.Exists(table, ref); err != nil {
		return "", err
	} else if ok {
		return ref, nil
	}
	id, err := s.FindByName(table, ref)
	if err != nil {
		return "", err
	}
	if id == "" {
		var names []string
		if table == "accounts" {
			as, _ := s.Accounts()
			for _, a := range as {
				names = append(names, a.Name)
			}
		} else {
			cs, _ := s.Categories()
			for _, c := range cs {
				names = append(names, c.Name)
			}
		}
		return "", fmt.Errorf("no %s named %q; available: %s", kind, ref, strings.Join(names, ", "))
	}
	return id, nil
}

// categoryIn resolves a category name or id within an account (accountID ""
// means any account; the name must then be unambiguous).
func categoryIn(s *store.Store, ref, accountID string) (store.Category, error) {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return store.Category{}, fmt.Errorf("empty category")
	}
	cs, err := s.Categories()
	if err != nil {
		return store.Category{}, err
	}
	accName := accountNames(s)
	var matches []store.Category
	for _, c := range cs {
		if c.ID == ref {
			if accountID != "" && c.AccountID != "" && c.AccountID != accountID {
				return c, fmt.Errorf("category %q belongs to account %q, not %q", c.Name, accName[c.AccountID], accName[accountID])
			}
			return c, nil
		}
		if strings.EqualFold(c.Name, ref) && (accountID == "" || c.AccountID == accountID || c.AccountID == "") {
			matches = append(matches, c)
		}
	}
	switch {
	case len(matches) == 1:
		return matches[0], nil
	case len(matches) > 1:
		var in []string
		for _, m := range matches {
			in = append(in, accName[m.AccountID])
		}
		return matches[0], fmt.Errorf("category %q exists in several accounts (%s); pass account", ref, strings.Join(in, ", "))
	}
	var names []string
	for _, c := range cs {
		if accountID == "" || c.AccountID == accountID {
			names = append(names, c.Name)
		}
	}
	where := ""
	if accountID != "" {
		where = " in account " + strconvQuote(accName[accountID])
	}
	return store.Category{}, fmt.Errorf("no category named %q%s; available: %s", ref, where, strings.Join(names, ", "))
}

func strconvQuote(s string) string { return fmt.Sprintf("%q", s) }

func accountNames(s *store.Store) map[string]string {
	m := map[string]string{}
	as, _ := s.Accounts()
	for _, a := range as {
		m[a.ID] = a.Name
	}
	return m
}

// categoryFilter turns category names/ids into ids for filtering: a name
// matches that category in every account (or only in accountID), and a group
// includes its sub-categories.
func categoryFilter(s *store.Store, refs []string, accountID string) ([]string, error) {
	cs, err := s.Categories()
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	var out []string
	add := func(id string) {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	for _, ref := range refs {
		found := false
		for _, c := range cs {
			if c.ID == ref || (strings.EqualFold(c.Name, strings.TrimSpace(ref)) && (accountID == "" || c.AccountID == accountID)) {
				found = true
				add(c.ID)
				for _, k := range cs {
					if k.ParentID == c.ID {
						add(k.ID)
					}
				}
			}
		}
		if !found {
			if _, err := categoryIn(s, ref, accountID); err != nil {
				return nil, err
			}
		}
	}
	return out, nil
}

// Output shapes ---------------------------------------------------------------

type txOut struct {
	ID       string  `json:"id"`
	Date     string  `json:"date"`
	Amount   float64 `json:"amount"`
	Currency string  `json:"currency"`
	Account  string  `json:"account"`
	Category string  `json:"category"`
	Note     string  `json:"note,omitempty"`
	Excluded bool    `json:"exclude_report,omitempty"`
	// Transfers: both legs share transfer_id; transfer_with is the other leg's account.
	TransferID   string `json:"transfer_id,omitempty"`
	TransferWith string `json:"transfer_with,omitempty"`
	// Stock accounts.
	Symbol   string  `json:"symbol,omitempty"`
	Quantity float64 `json:"quantity,omitempty"`
	Price    float64 `json:"price,omitempty"`
	Card     string  `json:"card,omitempty"`
}

func outTx(t store.Transaction) txOut {
	o := txOut{ID: t.ID, Date: t.Date, Amount: toMajor(t.Amount), Currency: t.Currency, Account: t.Account, Category: t.Category, Note: t.Note, Excluded: t.ExcludeReport,
		Symbol: t.Symbol, Quantity: t.Quantity, Price: t.Price, Card: t.Card}
	if t.TransferID != "" {
		o.TransferID, o.Category, o.Excluded = t.TransferID, "Transfer", false
	}
	return o
}

// outTxs shapes transactions for output, naming the other account of each transfer.
func outTxs(s *store.Store, txs []store.Transaction) []txOut {
	out := []txOut{}
	peer := map[string][]store.Transaction{}
	for _, t := range txs {
		o := outTx(t)
		if t.TransferID != "" {
			legs, ok := peer[t.TransferID]
			if !ok {
				legs, _ = s.TransferLegs(t.TransferID)
				peer[t.TransferID] = legs
			}
			for _, l := range legs {
				if l.ID != t.ID {
					o.TransferWith = l.Account
				}
			}
		}
		out = append(out, o)
	}
	return out
}

// Handlers ---------------------------------------------------------------------

func listAccounts(s *store.Store, _ json.RawMessage) (any, error) {
	as, err := s.Accounts()
	if err != nil {
		return nil, err
	}
	type out struct {
		ID       string  `json:"id"`
		Name     string  `json:"name"`
		Currency string  `json:"currency"`
		Type     string  `json:"type"`
		Balance  float64 `json:"balance"`
		Archived bool    `json:"archived,omitempty"`
	}
	res := []out{}
	totals := map[string]float64{}
	for _, a := range as {
		res = append(res, out{a.ID, a.Name, a.Currency, a.Type, toMajor(a.Balance), a.Archived})
		totals[a.Currency] += toMajor(a.Balance)
	}
	for k, v := range totals {
		totals[k] = math.Round(v*100) / 100
	}
	return map[string]any{"accounts": res, "total_by_currency": totals}, nil
}

func listCategories(s *store.Store, raw json.RawMessage) (_ any, err error) {
	var a struct {
		Type    string `json:"type"`
		Account string `json:"account"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	accID := ""
	if a.Account != "" {
		if accID, err = resolve(s, "accounts", a.Account); err != nil {
			return nil, err
		}
	}
	cs, err := s.Categories()
	if err != nil {
		return nil, err
	}
	name := map[string]string{}
	for _, c := range cs {
		name[c.ID] = c.Name
	}
	accName := accountNames(s)
	type catOut struct {
		store.Category
		Parent  string `json:"parent,omitempty"`
		Account string `json:"account"`
	}
	out := []catOut{}
	for _, c := range cs {
		if (a.Type == "" || c.Type == a.Type) && (accID == "" || c.AccountID == accID) {
			out = append(out, catOut{c, name[c.ParentID], accName[c.AccountID]})
		}
	}
	return out, nil
}

type searchArgs struct {
	From      string   `json:"from"`
	To        string   `json:"to"`
	Account   string   `json:"account"`
	Category  []string `json:"category"`
	Query     string   `json:"query"`
	Type      string   `json:"type"`
	MinAmount *float64 `json:"min_amount"`
	MaxAmount *float64 `json:"max_amount"`
	Limit     int      `json:"limit"`
	Offset    int      `json:"offset"`
	Currency  string   `json:"currency"`
	GroupBy   string   `json:"group_by"`
	Card      string   `json:"card"`
}

func (a searchArgs) filter(s *store.Store) (store.TxFilter, error) {
	f := store.TxFilter{From: a.From, To: a.To, Query: a.Query, Type: a.Type, Limit: a.Limit, Offset: a.Offset, Currency: strings.ToUpper(a.Currency)}
	if a.Account != "" {
		id, err := resolve(s, "accounts", a.Account)
		if err != nil {
			return f, err
		}
		f.AccountIDs = []string{id}
	}
	if len(a.Category) > 0 {
		acc := ""
		if len(f.AccountIDs) == 1 {
			acc = f.AccountIDs[0]
		}
		ids, err := categoryFilter(s, a.Category, acc)
		if err != nil {
			return f, err
		}
		f.CategoryIDs = ids
	}
	if a.Card != "" {
		c, err := resolveCard(s, a.Card)
		if err != nil {
			return f, err
		}
		f.CardIDs = []string{c.ID}
	}
	if a.MinAmount != nil {
		v := toMinor(math.Abs(*a.MinAmount))
		f.MinAbs = &v
	}
	if a.MaxAmount != nil {
		v := toMinor(math.Abs(*a.MaxAmount))
		f.MaxAbs = &v
	}
	if f.Limit > 500 {
		f.Limit = 500
	}
	return f, nil
}

func searchTransactions(s *store.Store, raw json.RawMessage) (any, error) {
	var a searchArgs
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	f, err := a.filter(s)
	if err != nil {
		return nil, err
	}
	txs, total, err := s.Transactions(f)
	if err != nil {
		return nil, err
	}
	out := outTxs(s, txs)
	return map[string]any{"total": total, "returned": len(out), "transactions": out}, nil
}

type txArgs struct {
	ID            string   `json:"id"`
	IDs           []string `json:"ids"`
	Date          *string  `json:"date"`
	Amount        *float64 `json:"amount"`
	Type          string   `json:"type"`
	Category      *string  `json:"category"`
	Account       *string  `json:"account"`
	Note          *string  `json:"note"`
	ExcludeReport *bool    `json:"exclude_report"`
	Symbol        *string  `json:"symbol"`
	Quantity      *float64 `json:"quantity"`
	Price         *float64 `json:"price"`
	Card          *string  `json:"card"`
}

func catType(s *store.Store, id string) string {
	cs, _ := s.Categories()
	for _, c := range cs {
		if c.ID == id {
			return c.Type
		}
	}
	return "expense"
}

// apply merges args into t. isNew decides defaults.
func (a txArgs) apply(s *store.Store, t *store.Transaction, isNew bool) error {
	if a.Date != nil {
		t.Date = *a.Date
	} else if isNew {
		t.Date = today()
	}
	if err := validDate(t.Date); err != nil {
		return err
	}
	prevAccount := t.AccountID
	if a.Account != nil {
		id, err := resolve(s, "accounts", *a.Account)
		if err != nil {
			return err
		}
		t.AccountID = id
	} else if isNew {
		as, err := s.Accounts()
		if err != nil || len(as) == 0 {
			return fmt.Errorf("no accounts exist; create one first")
		}
		t.AccountID = as[0].ID
	}
	switch {
	case a.Category != nil: // categories belong to an account
		c, err := categoryIn(s, *a.Category, t.AccountID)
		if err != nil {
			return err
		}
		t.CategoryID = c.ID
	case !isNew && t.AccountID != prevAccount: // moved: use the same-named category of the new account
		c, err := categoryIn(s, t.Category, t.AccountID)
		if err != nil {
			return fmt.Errorf("moving to another account: %w (pass category)", err)
		}
		t.CategoryID = c.ID
	}
	if a.Type != "" && a.Type != "income" && a.Type != "expense" {
		return fmt.Errorf("type must be income or expense")
	}
	if a.Amount != nil {
		mag := toMinor(math.Abs(*a.Amount))
		switch {
		case a.Type == "income":
			t.Amount = mag
		case a.Type == "expense" || *a.Amount < 0:
			t.Amount = -mag
		case isNew || a.Category != nil:
			if catType(s, t.CategoryID) == "income" {
				t.Amount = mag
			} else {
				t.Amount = -mag
			}
		default: // keep existing sign
			if t.Amount < 0 {
				t.Amount = -mag
			} else {
				t.Amount = mag
			}
		}
	} else if a.Type == "income" {
		t.Amount = int64(math.Abs(float64(t.Amount)))
	} else if a.Type == "expense" {
		t.Amount = -int64(math.Abs(float64(t.Amount)))
	}
	if a.Note != nil {
		t.Note = *a.Note
	}
	if a.ExcludeReport != nil {
		t.ExcludeReport = *a.ExcludeReport
	}
	if a.Symbol != nil {
		t.Symbol, t.StockSet = strings.ToUpper(strings.TrimSpace(*a.Symbol)), true
		if t.Symbol == "" {
			t.Quantity, t.Price = 0, 0
		}
	}
	if a.Quantity != nil {
		if *a.Quantity < 0 {
			return fmt.Errorf("quantity can't be negative (a sell is a negative amount)")
		}
		t.Quantity, t.StockSet = *a.Quantity, true
	}
	if a.Price != nil {
		if *a.Price < 0 {
			return fmt.Errorf("price can't be negative")
		}
		t.Price, t.StockSet = *a.Price, true
	}
	if a.Card != nil {
		t.CardID, t.CardSet = "", true
		if strings.TrimSpace(*a.Card) != "" {
			c, err := resolveCard(s, *a.Card)
			if err != nil {
				return err
			}
			t.CardID = c.ID
		}
	}
	if t.CardID != "" {
		// a card belongs to one account: moving the transaction elsewhere drops it
		c, err := resolveCard(s, t.CardID)
		if err != nil || c.AccountID != t.AccountID {
			if a.Card != nil && strings.TrimSpace(*a.Card) != "" {
				return fmt.Errorf("card %q is used from another account", *a.Card)
			}
			t.CardID, t.CardSet = "", true
		}
	}
	if t.CategoryID == "" {
		return fmt.Errorf("category is required")
	}
	return nil
}

func fetchTx(s *store.Store, id string) (store.Transaction, error) {
	txs, _, err := s.Transactions(store.TxFilter{ID: id, Limit: 1})
	if err != nil {
		return store.Transaction{}, err
	}
	if len(txs) == 0 {
		return store.Transaction{}, fmt.Errorf("no transaction with id %q", id)
	}
	return txs[0], nil
}

func addTransaction(s *store.Store, raw json.RawMessage) (any, error) {
	var a txArgs
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	res, err := addMany(s, []txArgs{a})
	if err != nil {
		return nil, err
	}
	return res[0], nil
}

func addTransactions(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		Transactions []txArgs `json:"transactions"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	res, err := addMany(s, a.Transactions)
	if err != nil {
		return nil, err
	}
	return map[string]any{"added": len(res), "transactions": res}, nil
}

func addMany(s *store.Store, list []txArgs) ([]txOut, error) {
	var changes []store.Change
	var ids []string
	for i, a := range list {
		if a.Amount == nil {
			return nil, fmt.Errorf("transaction %d: amount is required", i+1)
		}
		if a.ID != "" || len(a.IDs) > 0 {
			return nil, fmt.Errorf("transaction %d: id is not allowed when adding", i+1)
		}
		var t store.Transaction
		if err := a.apply(s, &t, true); err != nil {
			return nil, fmt.Errorf("transaction %d: %w", i+1, err)
		}
		id := store.NewID()
		ids = append(ids, id)
		changes = append(changes, store.Change{Table: "transactions", ID: id, Data: t.Data()})
	}
	if err := s.PutMany(changes); err != nil {
		return nil, err
	}
	var out []txOut
	for _, id := range ids {
		t, err := fetchTx(s, id)
		if err != nil {
			return nil, err
		}
		out = append(out, outTx(t))
	}
	return out, nil
}

func updateTransaction(s *store.Store, raw json.RawMessage) (any, error) {
	var a txArgs
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	ids := a.IDs
	if a.ID != "" {
		ids = append(ids, a.ID)
	}
	if len(ids) == 0 {
		return nil, fmt.Errorf("give id or ids")
	}
	var changes []store.Change
	for _, id := range ids {
		t, err := fetchTx(s, id)
		if err != nil {
			return nil, err
		}
		if t.TransferID != "" {
			return nil, fmt.Errorf("transaction %s is part of a transfer between accounts; use update_transfer", id)
		}
		if err := a.apply(s, &t, false); err != nil {
			return nil, err
		}
		changes = append(changes, store.Change{Table: "transactions", ID: id, Data: t.Data()})
	}
	if err := s.PutMany(changes); err != nil {
		return nil, err
	}
	out := []txOut{}
	for _, id := range ids {
		t, _ := fetchTx(s, id)
		out = append(out, outTx(t))
	}
	return map[string]any{"updated": len(out), "transactions": out}, nil
}

func deleteTransaction(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		ID  string   `json:"id"`
		IDs []string `json:"ids"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	ids := a.IDs
	if a.ID != "" {
		ids = append(ids, a.ID)
	}
	if len(ids) == 0 {
		return nil, fmt.Errorf("give id or ids")
	}
	var changes []store.Change
	var deleted []txOut
	done := map[string]bool{}
	for _, id := range ids {
		t, err := fetchTx(s, id)
		if err != nil {
			return nil, err
		}
		legs := []store.Transaction{t}
		if t.TransferID != "" { // a transfer goes as a whole
			if legs, err = s.TransferLegs(t.TransferID); err != nil {
				return nil, err
			}
		}
		for _, l := range legs {
			if done[l.ID] {
				continue
			}
			done[l.ID] = true
			changes = append(changes, store.Change{Table: "transactions", ID: l.ID, Deleted: true, Data: l.Data()})
			deleted = append(deleted, outTx(l))
		}
	}
	return map[string]any{"deleted": deleted}, s.PutMany(changes)
}

func getSummary(s *store.Store, raw json.RawMessage) (any, error) {
	var a searchArgs
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	f, err := a.filter(s)
	if err != nil {
		return nil, err
	}
	g := a.GroupBy
	if g == "" {
		g = "category"
	}
	sg := g
	if g == "category_group" {
		sg = "group"
	}
	rows, err := s.Summary(f, sg)
	if err != nil {
		return nil, err
	}
	type out struct {
		Key      string  `json:"key"`
		Currency string  `json:"currency"`
		Income   float64 `json:"income"`
		Expense  float64 `json:"expense"`
		Net      float64 `json:"net"`
		Count    int64   `json:"count"`
	}
	res := []out{}
	totals := map[string]*out{}
	for _, r := range rows {
		o := out{r.Key, r.Currency, toMajor(r.Income), toMajor(-r.Expense), toMajor(r.Income + r.Expense), r.Count}
		res = append(res, o)
		t := totals[r.Currency]
		if t == nil {
			t = &out{Key: "TOTAL", Currency: r.Currency}
			totals[r.Currency] = t
		}
		t.Income += o.Income
		t.Expense += o.Expense
		t.Count += o.Count
	}
	if g == "category" || g == "category_group" || g == "account" {
		sort.SliceStable(res, func(i, j int) bool { return res[i].Expense+res[i].Income > res[j].Expense+res[j].Income })
	}
	var tot []out
	for _, t := range totals {
		t.Income = math.Round(t.Income*100) / 100
		t.Expense = math.Round(t.Expense*100) / 100
		t.Net = math.Round((t.Income-t.Expense)*100) / 100
		tot = append(tot, *t)
	}
	return map[string]any{"group_by": g, "from": a.From, "to": a.To, "rows": res, "totals": tot,
		"note": "expense is shown as a positive number; net = income - expense"}, nil
}

func getSettings(s *store.Store, raw json.RawMessage) (any, error) {
	if len(raw) > 0 {
		if err := decode(raw, &struct{}{}); err != nil {
			return nil, err
		}
	}
	d := s.MonthStartDay()
	m := store.PeriodOf(today(), d)
	from, to, _ := store.PeriodRange(m, d)
	w := s.WeekStartDay()
	wfrom, wto := store.WeekRange(today(), w)
	return map[string]any{"month_start_day": d, "current_month": m, "current_month_from": from, "current_month_to": to,
		"week_start": weekDays[w], "current_week_from": wfrom, "current_week_to": wto}, nil
}

var weekDays = []string{"sunday", "monday"}

func updateSettings(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		MonthStartDay *float64 `json:"month_start_day"`
		WeekStart     *string  `json:"week_start"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	if a.MonthStartDay == nil && a.WeekStart == nil {
		return nil, fmt.Errorf("give month_start_day or week_start")
	}
	w := -1
	if a.WeekStart != nil {
		w = slices.Index(weekDays, strings.ToLower(*a.WeekStart))
		if w < 0 {
			return nil, fmt.Errorf("week_start must be sunday or monday")
		}
	}
	if a.MonthStartDay != nil {
		d := int(*a.MonthStartDay)
		if float64(d) != *a.MonthStartDay || d < 1 || d > 28 {
			return nil, fmt.Errorf("month_start_day must be a whole number from 1 to 28")
		}
		if _, err := s.Put("settings", "month_start_day", map[string]any{"value": fmt.Sprint(d)}, false); err != nil {
			return nil, err
		}
	}
	if w >= 0 {
		if _, err := s.Put("settings", "week_start_day", map[string]any{"value": fmt.Sprint(w)}, false); err != nil {
			return nil, err
		}
	}
	return getSettings(s, nil)
}

func listBudgets(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		Month string `json:"month"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	if a.Month == "" {
		a.Month = store.PeriodOf(today(), s.MonthStartDay())
	}
	from, to, uses, err := s.BudgetUsage(a.Month)
	if err != nil {
		return nil, err
	}
	type out struct {
		ID        string  `json:"id"`
		Category  string  `json:"category"`
		Budget    float64 `json:"budget"`
		Spent     float64 `json:"spent"`
		Remaining float64 `json:"remaining"`
	}
	res := []out{}
	for _, b := range uses {
		res = append(res, out{b.ID, b.Category, toMajor(b.Amount), toMajor(b.Spent), toMajor(b.Amount - b.Spent)})
	}
	return map[string]any{"month": a.Month, "from": from, "to": to, "budgets": res}, nil
}

func setBudget(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		Category string  `json:"category"`
		Account  string  `json:"account"`
		Amount   float64 `json:"amount"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	accID := ""
	if a.Account != "" {
		var err error
		if accID, err = resolve(s, "accounts", a.Account); err != nil {
			return nil, err
		}
	}
	cat, err := categoryIn(s, a.Category, accID)
	if err != nil {
		return nil, err
	}
	cid := cat.ID
	bs, _ := s.Budgets()
	id := ""
	for _, b := range bs {
		if b.CategoryID == cid {
			id = b.ID
		}
	}
	if a.Amount <= 0 {
		if id == "" {
			return map[string]any{"removed": false}, nil
		}
		_, err := s.Put("budgets", id, store.Budget{CategoryID: cid}.Data(), true)
		return map[string]any{"removed": true}, err
	}
	if id == "" {
		id = store.NewID()
	}
	_, err = s.Put("budgets", id, store.Budget{CategoryID: cid, Amount: toMinor(a.Amount)}.Data(), false)
	return map[string]any{"id": id, "category": a.Category, "amount": a.Amount}, err
}

func getCategory(s *store.Store, id string) (store.Category, error) {
	cs, err := s.Categories()
	if err != nil {
		return store.Category{}, err
	}
	for _, c := range cs {
		if c.ID == id {
			return c, nil
		}
	}
	return store.Category{}, fmt.Errorf("category not found")
}

func createCategory(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct{ Name, Type, Icon, Color, Parent, Account string }
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	a.Name = strings.TrimSpace(a.Name)
	if a.Name == "" || (a.Type != "income" && a.Type != "expense") {
		return nil, fmt.Errorf("name and type (income|expense) are required")
	}
	accID, err := accountOrFirst(s, a.Account)
	if err != nil {
		return nil, err
	}
	if id, _ := s.FindCategory(a.Name, accID); id != "" {
		return nil, fmt.Errorf("category %q already exists in this account (id %s)", a.Name, id)
	}
	if a.Icon == "" || a.Color == "" {
		icon, color := defaultStyle(a.Type)
		if a.Icon == "" {
			a.Icon = icon
		}
		if a.Color == "" {
			a.Color = color
		}
	}
	c := store.Category{ID: store.NewID(), Name: a.Name, Type: a.Type, Icon: a.Icon, Color: a.Color, AccountID: accID}
	if a.Parent != "" {
		pid, err := checkParent(s, c, a.Parent)
		if err != nil {
			return nil, err
		}
		c.ParentID = pid
	}
	_, err = s.Put("categories", c.ID, c.Data(), false)
	return c, err
}

// accountOrFirst resolves an account reference, defaulting to the first account.
func accountOrFirst(s *store.Store, ref string) (string, error) {
	if ref != "" {
		return resolve(s, "accounts", ref)
	}
	as, err := s.Accounts()
	if err != nil || len(as) == 0 {
		return "", fmt.Errorf("no accounts exist; create one first")
	}
	return as[0].ID, nil
}

func defaultStyle(typ string) (string, string) {
	if typ == "income" {
		return "💰", "#27ae60"
	}
	return "📦", "#7f8c8d"
}

func updateCategory(s *store.Store, raw json.RawMessage) (_ any, err error) {
	var a struct {
		Category, Name, Type, Icon, Color string
		Account                           string
		MergeInto                         string  `json:"merge_into"`
		Delete                            bool    `json:"delete"`
		Parent                            *string `json:"parent"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	accID := ""
	if a.Account != "" {
		if accID, err = resolve(s, "accounts", a.Account); err != nil {
			return nil, err
		}
	}
	c, err := categoryIn(s, a.Category, accID)
	if err != nil {
		return nil, err
	}
	id := c.ID
	if a.MergeInto != "" {
		tc, err := categoryIn(s, a.MergeInto, c.AccountID) // same account only
		if err != nil {
			return nil, err
		}
		target := tc.ID
		if target == id {
			return nil, fmt.Errorf("cannot merge a category into itself")
		}
		txs, _, err := s.Transactions(store.TxFilter{CategoryIDs: []string{id}, Limit: 1 << 30})
		if err != nil {
			return nil, err
		}
		var changes []store.Change
		for _, t := range txs {
			t.CategoryID = target
			changes = append(changes, store.Change{Table: "transactions", ID: t.ID, Data: t.Data()})
		}
		changes = append(changes, store.Change{Table: "categories", ID: id, Deleted: true, Data: c.Data()})
		changes = append(changes, orphanChildren(s, id)...)
		return map[string]any{"moved_transactions": len(txs), "deleted": c.Name}, s.PutMany(changes)
	}
	if a.Delete {
		n, err := s.CountTx("category_id", id)
		if err != nil {
			return nil, err
		}
		if n > 0 {
			return nil, fmt.Errorf("category %q has %d transactions; use merge_into instead", c.Name, n)
		}
		changes := append([]store.Change{{Table: "categories", ID: id, Deleted: true, Data: c.Data()}}, orphanChildren(s, id)...)
		return map[string]any{"deleted": c.Name}, s.PutMany(changes)
	}
	if a.Name != "" {
		c.Name = strings.TrimSpace(a.Name)
	}
	if a.Type != "" {
		if a.Type != "income" && a.Type != "expense" {
			return nil, fmt.Errorf("type must be income or expense")
		}
		c.Type = a.Type
	}
	if a.Icon != "" {
		c.Icon = a.Icon
	}
	if a.Color != "" {
		c.Color = a.Color
	}
	if a.Parent != nil {
		if strings.TrimSpace(*a.Parent) == "" {
			c.ParentID = ""
		} else if c.ParentID, err = checkParent(s, c, *a.Parent); err != nil {
			return nil, err
		}
	}
	changes := []store.Change{{Table: "categories", ID: id, Data: c.Data()}}
	if a.Type != "" { // children follow their group's type
		cs, _ := s.Categories()
		for _, ch := range cs {
			if ch.ParentID == id && ch.Type != c.Type {
				ch.Type = c.Type
				changes = append(changes, store.Change{Table: "categories", ID: ch.ID, Data: ch.Data()})
			}
		}
	}
	return c, s.PutMany(changes)
}

// checkParent validates that ref can be the parent group of c (one level deep).
func checkParent(s *store.Store, c store.Category, ref string) (string, error) {
	pc, err := categoryIn(s, ref, c.AccountID) // groups stay inside one account
	if err != nil {
		return "", err
	}
	pid := pc.ID
	if pid == c.ID {
		return "", fmt.Errorf("a category cannot be its own parent")
	}
	cs, err := s.Categories()
	if err != nil {
		return "", err
	}
	for _, x := range cs {
		if x.ID == pid {
			if x.ParentID != "" {
				return "", fmt.Errorf("%q is itself inside a group; groups are one level deep", x.Name)
			}
			if x.Type != c.Type {
				return "", fmt.Errorf("%q is an %s category but %q is %s", x.Name, x.Type, c.Name, c.Type)
			}
		}
		if c.ID != "" && x.ParentID == c.ID {
			return "", fmt.Errorf("%q has its own sub-categories, so it cannot go inside another group", c.Name)
		}
	}
	return pid, nil
}

// orphanChildren makes the children of a deleted group top-level again.
func orphanChildren(s *store.Store, id string) []store.Change {
	cs, _ := s.Categories()
	var out []store.Change
	for _, c := range cs {
		if c.ParentID == id {
			c.ParentID = ""
			out = append(out, store.Change{Table: "categories", ID: c.ID, Data: c.Data()})
		}
	}
	return out
}

func createAccount(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		Name, Currency, Type string
		InitialBalance       float64 `json:"initial_balance"`
		CopyFrom             string  `json:"copy_categories_from"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	a.Name = strings.TrimSpace(a.Name)
	if a.Name == "" {
		return nil, fmt.Errorf("name is required")
	}
	if id, _ := s.FindByName("accounts", a.Name); id != "" {
		return nil, fmt.Errorf("account %q already exists", a.Name)
	}
	if a.Currency == "" {
		a.Currency = "THB"
	}
	typ, err := accountType(a.Type)
	if err != nil {
		return nil, err
	}
	if typ == "" {
		typ = store.AccountSaving
	}
	as, _ := s.Accounts()
	acc := store.Account{ID: store.NewID(), Name: a.Name, Currency: strings.ToUpper(a.Currency), Sort: int64(len(as)), Type: typ}
	changes := []store.Change{{Table: "accounts", ID: acc.ID, Data: acc.Data()}}
	copied := map[string]string{} // lower name -> new id
	if a.CopyFrom != "" {
		src, err := resolve(s, "accounts", a.CopyFrom)
		if err != nil {
			return nil, err
		}
		cs, _ := s.Categories()
		newID := map[string]string{}
		for _, c := range cs {
			if c.AccountID == src {
				newID[c.ID] = store.NewID()
			}
		}
		for _, c := range cs {
			if c.AccountID != src {
				continue
			}
			n := c
			n.ID, n.AccountID, n.ParentID = newID[c.ID], acc.ID, newID[c.ParentID]
			copied[strings.ToLower(n.Name)] = n.ID
			changes = append(changes, store.Change{Table: "categories", ID: n.ID, Data: n.Data()})
		}
	}
	if a.InitialBalance != 0 {
		cid := copied["other income"]
		if cid == "" {
			cid = store.NewID()
			changes = append(changes, store.Change{Table: "categories", ID: cid, Data: store.Category{Name: "Other Income", Type: "income", Icon: "💰", Color: "#27ae60", AccountID: acc.ID}.Data()})
		}
		t := store.Transaction{Date: today(), Amount: toMinor(a.InitialBalance), AccountID: acc.ID, CategoryID: cid, Note: "Initial Balance"}
		changes = append(changes, store.Change{Table: "transactions", ID: store.NewID(), Data: t.Data()})
	}
	if err := s.PutMany(changes); err != nil {
		return nil, err
	}
	acc.Balance = toMinor(a.InitialBalance)
	return map[string]any{"id": acc.ID, "name": acc.Name, "currency": acc.Currency, "type": acc.Type, "balance": a.InitialBalance, "categories_copied": len(copied)}, nil
}

func updateAccount(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		Account, Name, Currency, Type string
		Archived                      *bool
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	id, err := resolve(s, "accounts", a.Account)
	if err != nil {
		return nil, err
	}
	as, _ := s.Accounts()
	var acc store.Account
	for _, x := range as {
		if x.ID == id {
			acc = x
		}
	}
	if a.Name != "" {
		acc.Name = strings.TrimSpace(a.Name)
	}
	if a.Currency != "" {
		acc.Currency = strings.ToUpper(a.Currency)
	}
	if a.Archived != nil {
		acc.Archived = *a.Archived
	}
	typ, err := accountType(a.Type)
	if err != nil {
		return nil, err
	}
	if typ != "" {
		acc.Type = typ
	}
	_, err = s.Put("accounts", id, acc.Data(), false)
	return map[string]any{"id": id, "name": acc.Name, "currency": acc.Currency, "type": acc.Type, "archived": acc.Archived}, err
}

// adjustBalance adds the transaction that brings an account's balance to the one given, like Money Lover's
// "Adjust Balance": Other Income when it goes up, Other Expense when it goes down, excluded from reports.
func adjustBalance(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		Account, Date string
		Balance       *float64
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	if a.Balance == nil {
		return nil, fmt.Errorf("balance is required")
	}
	id, err := resolve(s, "accounts", a.Account)
	if err != nil {
		return nil, err
	}
	if a.Date == "" {
		a.Date = today()
	} else if err := validDate(a.Date); err != nil {
		return nil, err
	}
	as, err := s.Accounts()
	if err != nil {
		return nil, err
	}
	var acc store.Account
	for _, x := range as {
		if x.ID == id {
			acc = x
		}
	}
	diff := toMinor(*a.Balance) - acc.Balance
	res := map[string]any{"account": acc.Name, "currency": acc.Currency, "previous_balance": toMajor(acc.Balance), "balance": toMajor(acc.Balance + diff), "adjustment": toMajor(diff)}
	if diff == 0 {
		return res, nil
	}
	typ, name := "income", "Other Income"
	if diff < 0 {
		typ, name = "expense", "Other Expense"
	}
	var changes []store.Change
	cid := ""
	cs, _ := s.Categories()
	for _, c := range cs {
		if c.AccountID == id && strings.EqualFold(c.Name, name) {
			cid = c.ID
			break
		}
	}
	if cid == "" {
		cid = store.NewID()
		icon, color := defaultStyle(typ)
		changes = append(changes, store.Change{Table: "categories", ID: cid, Data: store.Category{Name: name, Type: typ, Icon: icon, Color: color, AccountID: id}.Data()})
	}
	t := store.Transaction{Date: a.Date, Amount: diff, AccountID: id, CategoryID: cid, Note: "Adjust Balance", ExcludeReport: true}
	tid := store.NewID()
	changes = append(changes, store.Change{Table: "transactions", ID: tid, Data: t.Data()})
	if err := s.PutMany(changes); err != nil {
		return nil, err
	}
	res["transaction_id"] = tid
	return res, nil
}
