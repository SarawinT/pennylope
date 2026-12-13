// Package importer reads Money Lover CSV exports.
package importer

import (
	"bufio"
	"bytes"
	"crypto/sha1"
	"encoding/csv"
	"encoding/hex"
	"fmt"
	"io"
	"math"
	"strconv"
	"strings"
	"time"

	"pennylope/internal/store"
)

// Row is one parsed Money Lover transaction.
type Row struct {
	Note          string
	Amount        int64 // minor units, negative = expense
	Category      string
	Account       string
	Currency      string
	Date          string // YYYY-MM-DD
	ExcludeReport bool
}

// Parse reads a Money Lover export. It accepts both the plain CSV layout and
// the variant where every line is additionally wrapped in quotes.
func Parse(r io.Reader) ([]Row, error) {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 1024*1024), 1024*1024)
	var lines []string
	for sc.Scan() {
		lines = append(lines, sc.Text())
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	if len(lines) == 0 {
		return nil, fmt.Errorf("empty file")
	}
	lines[0] = strings.TrimPrefix(lines[0], "\ufeff")
	wrapped := strings.HasPrefix(lines[0], `"ID,`)
	unwrap := func(l string) string {
		if wrapped && len(l) >= 2 && l[0] == '"' && l[len(l)-1] == '"' {
			return strings.ReplaceAll(l[1:len(l)-1], `""`, `"`)
		}
		return l
	}
	header, err := csv.NewReader(strings.NewReader(unwrap(lines[0]))).Read()
	if err != nil {
		return nil, fmt.Errorf("header: %w", err)
	}
	idx := map[string]int{}
	for i, h := range header {
		idx[strings.TrimSpace(h)] = i
	}
	for _, need := range []string{"Note", "Amount", "Category", "Account", "Currency", "Date"} {
		if _, ok := idx[need]; !ok {
			return nil, fmt.Errorf("missing column %q (is this a Money Lover export?)", need)
		}
	}
	var buf bytes.Buffer
	for _, l := range lines[1:] {
		if strings.TrimSpace(l) == "" {
			continue
		}
		buf.WriteString(unwrap(l))
		buf.WriteByte('\n')
	}
	cr := csv.NewReader(&buf)
	cr.FieldsPerRecord = len(header)
	recs, err := cr.ReadAll()
	if err != nil {
		return nil, err
	}
	out := make([]Row, 0, len(recs))
	for n, rec := range recs {
		get := func(k string) string {
			if i, ok := idx[k]; ok {
				return strings.TrimSpace(rec[i])
			}
			return ""
		}
		amt, err := strconv.ParseFloat(get("Amount"), 64)
		if err != nil {
			return nil, fmt.Errorf("row %d: amount %q", n+2, get("Amount"))
		}
		d, err := time.Parse("02/01/2006", get("Date"))
		if err != nil {
			return nil, fmt.Errorf("row %d: date %q", n+2, get("Date"))
		}
		out = append(out, Row{
			Note:          get("Note"),
			Amount:        int64(math.Round(amt * 100)),
			Category:      get("Category"),
			Account:       get("Account"),
			Currency:      strings.ToUpper(get("Currency")),
			Date:          d.Format("2006-01-02"),
			ExcludeReport: strings.EqualFold(get("Exclude Report"), "true"),
		})
	}
	return out, nil
}

// Result summarizes an import.
type Result struct {
	Rows       int `json:"rows"`
	Added      int `json:"added"`
	Skipped    int `json:"skipped"` // already imported
	Accounts   int `json:"new_accounts"`
	Categories int `json:"new_categories"`
}

func hashID(prefix string, parts ...string) string {
	h := sha1.Sum([]byte(strings.Join(parts, "\x1f")))
	return prefix + hex.EncodeToString(h[:12])
}

// Import writes rows into the store. Transaction ids are derived from the row
// contents, so importing the same export twice adds nothing.
func Import(s *store.Store, rows []Row) (Result, error) {
	res := Result{Rows: len(rows)}
	var changes []store.Change

	accIDs := map[string]string{}
	accSort := int64(0)
	if existing, err := s.Accounts(); err == nil {
		accSort = int64(len(existing))
	}
	for _, r := range rows {
		if _, ok := accIDs[r.Account]; ok {
			continue
		}
		id, err := s.FindByName("accounts", r.Account)
		if err != nil {
			return res, err
		}
		if id == "" {
			id = hashID("acc-", strings.ToLower(r.Account))
			cur := r.Currency
			if cur == "" {
				cur = "THB"
			}
			changes = append(changes, store.Change{Table: "accounts", ID: id, Data: store.Account{Name: r.Account, Currency: cur, Sort: accSort}.Data()})
			accSort++
			res.Accounts++
		}
		accIDs[r.Account] = id
	}

	// Each account has its own categories. A category's type is the sign of
	// the majority of its amounts in that account.
	type ck struct{ acc, cat string } // account id, category name
	catKey := func(r Row) ck { return ck{accIDs[r.Account], r.Category} }
	signs := map[ck]int{}
	for _, r := range rows {
		if r.Amount >= 0 {
			signs[catKey(r)]++
		} else {
			signs[catKey(r)]--
		}
	}
	catIDs := map[ck]string{}
	newCats := map[ck]int{} // -> index in changes
	for _, r := range rows {
		k := catKey(r)
		if _, ok := catIDs[k]; ok {
			continue
		}
		id, err := s.FindCategory(r.Category, k.acc)
		if err != nil {
			return res, err
		}
		if id == "" {
			id = hashID("cat-", strings.ToLower(r.Account), strings.ToLower(r.Category))
			typ := "expense"
			if signs[k] > 0 {
				typ = "income"
			}
			icon, color := Style(r.Category, typ)
			newCats[k] = len(changes)
			changes = append(changes, store.Change{Table: "categories", ID: id, Data: store.Category{Name: r.Category, Type: typ, Icon: icon, Color: color, AccountID: k.acc}.Data()})
			res.Categories++
		}
		catIDs[k] = id
	}

	// Put newly created categories into their usual parent group (same account and type).
	existing, _ := s.Categories()
	typeOf, idOf := map[ck]string{}, map[ck]string{}
	lk := func(acc, name string) ck { return ck{acc, strings.ToLower(name)} }
	for _, c := range existing {
		typeOf[lk(c.AccountID, c.Name)], idOf[lk(c.AccountID, c.Name)] = c.Type, c.ID
		if c.ParentID != "" {
			typeOf[lk(c.AccountID, c.Name)] = "child:" + c.Type // a child cannot be a parent
		}
	}
	for k, i := range newCats {
		typeOf[lk(k.acc, k.cat)], idOf[lk(k.acc, k.cat)] = changes[i].Data["type"].(string), changes[i].ID
	}
	for k, i := range newCats {
		parent, ok := DefaultGroups[strings.ToLower(k.cat)]
		if !ok {
			continue
		}
		if _, parentIsChild := DefaultGroups[strings.ToLower(parent)]; parentIsChild {
			continue
		}
		if typeOf[lk(k.acc, parent)] == changes[i].Data["type"] {
			changes[i].Data["parent_id"] = idOf[lk(k.acc, parent)]
		}
	}

	// Identical rows on the same day are legitimate (two 40฿ meals), so the
	// occurrence index is part of the id.
	// The export lists newest first, so earlier rows get later creation times.
	seen := map[string]int{}
	base := time.Now().UnixMilli()
	for i, r := range rows {
		key := strings.Join([]string{r.Date, strconv.FormatInt(r.Amount, 10), r.Category, r.Account, r.Note}, "|")
		seen[key]++
		id := hashID("ml-", key, strconv.Itoa(seen[key]))
		ok, err := s.Exists("transactions", id)
		if err != nil {
			return res, err
		}
		if ok {
			res.Skipped++
			continue
		}
		t := store.Transaction{Date: r.Date, Amount: r.Amount, AccountID: accIDs[r.Account], CategoryID: catIDs[catKey(r)], Note: r.Note, ExcludeReport: r.ExcludeReport, CreatedAt: base - int64(i)}
		changes = append(changes, store.Change{Table: "transactions", ID: id, Data: t.Data()})
		res.Added++
	}
	return res, s.PutMany(changes)
}

// DefaultGroups maps a category name (lower case) to its usual parent group,
// following Money Lover's built-in hierarchy.
var DefaultGroups = map[string]string{
	"meal": "Food & Beverage", "restaurants": "Food & Beverage", "dessert": "Food & Beverage",
	"alcohol": "Food & Beverage", "café": "Food & Beverage", "coffee": "Food & Beverage",
	"internet bill": "Bills & Utilities", "phone bill": "Bills & Utilities", "electricity bill": "Bills & Utilities",
	"water bill": "Bills & Utilities", "gas bill": "Bills & Utilities", "television bill": "Bills & Utilities",
	"rentals":  "Bills & Utilities",
	"clothing": "Shopping", "footwear": "Shopping", "electronics": "Shopping", "accessories": "Shopping",
	"doctor": "Health & Fitness", "pharmacy": "Health & Fitness", "personal care": "Health & Fitness", "sports": "Health & Fitness",
	"movies": "Entertainment", "games": "Entertainment",
	"gifts": "Gifts & Donations", "charity": "Gifts & Donations", "funeral": "Gifts & Donations", "marriage": "Gifts & Donations",
	"home improvement": "Family", "home services": "Family", "children & babies": "Family", "pets": "Family",
	"stock": "Investment", "mutual fund": "Investment", "gold": "Investment",
	"sell profit": "Sell", "selling": "Sell",
}

// Style picks a default emoji and color for well-known category names.
func Style(name, typ string) (string, string) {
	m := map[string][2]string{
		"meal": {"🍚", "#e8743b"}, "food & beverage": {"🍔", "#f2a33a"}, "restaurants": {"🍽️", "#d9534f"},
		"dessert": {"🍰", "#e879a6"}, "alcohol": {"🍺", "#c08b2c"}, "entertainment": {"🎉", "#9b59b6"},
		"games": {"🎮", "#7b61ff"}, "movies": {"🎬", "#6c5ce7"}, "gifts": {"🎁", "#e84393"},
		"gifts & donations": {"💝", "#e84393"}, "transportation": {"🚆", "#0984e3"}, "travel": {"✈️", "#00a8cc"},
		"personal care": {"🧴", "#fd79a8"}, "laundry": {"🧺", "#74b9ff"}, "fees & charges": {"🧾", "#636e72"},
		"home improvement": {"🛠️", "#a0522d"}, "home services": {"🏠", "#8d6e63"}, "rentals": {"🏢", "#795548"},
		"education": {"📚", "#2d98da"}, "books": {"📖", "#3867d6"}, "electronics": {"💻", "#4b6584"},
		"pharmacy": {"💊", "#20bf6b"}, "doctor": {"🩺", "#26de81"}, "health & fitness": {"🏋️", "#0fb9b1"},
		"internet bill": {"🌐", "#45aaf2"}, "phone bill": {"📱", "#4b7bec"}, "electricity bill": {"💡", "#f7b731"},
		"bills & utilities": {"🧾", "#778ca3"}, "shopping": {"🛍️", "#eb3b5a"}, "clothing": {"👕", "#fa8231"},
		"footwear": {"👟", "#a55eea"}, "friends & lover": {"💞", "#fc5c65"}, "family": {"👨‍👩‍👧", "#fd9644"},
		"lending": {"🤝", "#8854d0"}, "lending return": {"↩️", "#20bf6b"}, "investment": {"📈", "#0a8754"},
		"stock": {"📊", "#16a085"}, "mutual fund": {"🏦", "#1abc9c"}, "gold": {"🪙", "#d4ac0d"},
		"salary": {"💼", "#27ae60"}, "side job": {"🧑‍💻", "#2ecc71"}, "other income": {"💰", "#27ae60"},
		"other expense": {"📦", "#7f8c8d"}, "sell": {"🏷️", "#16a085"}, "selling": {"🏷️", "#16a085"},
		"sell profit": {"💹", "#16a085"}, "refund": {"↩️", "#2ecc71"}, "collect interest": {"🏛️", "#27ae60"},
		"award": {"🏆", "#f1c40f"}, "incoming transfer": {"⬇️", "#3498db"}, "withdrawal": {"⬆️", "#e67e22"},
	}
	if v, ok := m[strings.ToLower(name)]; ok {
		return v[0], v[1]
	}
	if typ == "income" {
		return "💰", "#27ae60"
	}
	return "📦", "#7f8c8d"
}
