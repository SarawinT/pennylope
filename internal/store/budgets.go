package store

// BudgetUse is a budget with what was spent against it in one month.
type BudgetUse struct {
	ID         string
	CategoryID string
	Category   string
	Currency   string // the category's account currency
	Amount     int64  // budget, minor units
	Spent      int64  // expenses in the month, minor units (positive); a group counts its sub-categories
}

// BudgetUsage returns every budget with its spending in month (YYYY-MM), and the month's date range.
// Transfers and rows excluded from reports don't count.
func (s *Store) BudgetUsage(month string) (from, to string, out []BudgetUse, err error) {
	if from, to, err = PeriodRange(month, s.MonthStartDay()); err != nil {
		return
	}
	bs, err := s.Budgets()
	if err != nil {
		return
	}
	rows, err := s.Summary(TxFilter{From: from, To: to}, "category_id")
	if err != nil {
		return
	}
	cats, err := s.Categories()
	if err != nil {
		return
	}
	accs, err := s.Accounts()
	if err != nil {
		return
	}
	cur := map[string]string{}
	for _, a := range accs {
		cur[a.ID] = a.Currency
	}
	name, parent, ccur := map[string]string{}, map[string]string{}, map[string]string{}
	for _, c := range cats {
		name[c.ID], parent[c.ID], ccur[c.ID] = c.Name, c.ParentID, cur[c.AccountID]
	}
	spent := map[string]int64{}
	for _, r := range rows {
		spent[r.Key] += -r.Expense
		if p := parent[r.Key]; p != "" {
			spent[p] += -r.Expense
		}
	}
	for _, b := range bs {
		out = append(out, BudgetUse{b.ID, b.CategoryID, name[b.CategoryID], ccur[b.CategoryID], b.Amount, spent[b.CategoryID]})
	}
	return
}
