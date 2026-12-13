package store

import "sort"

// assignCategoryAccounts gives every category without an account one, so each
// account has its own category list. A category is kept for the account that
// used it most; other accounts that used it get their own copy, and their
// transactions move to that copy. Unused categories go to the first account.
// Groups are kept: a sub-category's parent is copied into its account if needed.
// Writes go through Put, so they sync to every device.
func (s *Store) assignCategoryAccounts() error {
	cats, err := s.Categories()
	if err != nil {
		return err
	}
	var orphans []Category
	byID := map[string]Category{}
	for _, c := range cats {
		byID[c.ID] = c
		if c.AccountID == "" {
			orphans = append(orphans, c)
		}
	}
	if len(orphans) == 0 {
		return nil
	}
	accs, err := s.Accounts()
	if err != nil || len(accs) == 0 {
		return err
	}
	valid := map[string]bool{}
	for _, a := range accs {
		valid[a.ID] = true
	}
	// accounts that used each category, most-used first
	rows, err := s.db.Query(`SELECT category_id, account_id, COUNT(*) n FROM transactions WHERE deleted=0 GROUP BY 1, 2 ORDER BY n DESC, account_id`)
	if err != nil {
		return err
	}
	used := map[string][]string{}
	for rows.Next() {
		var c, a string
		var n int
		if err := rows.Scan(&c, &a, &n); err != nil {
			rows.Close()
			return err
		}
		if valid[a] {
			used[c] = append(used[c], a)
		}
	}
	rows.Close()

	// groups first, so children can find their parent's account
	sort.SliceStable(orphans, func(i, j int) bool { return orphans[i].ParentID == "" && orphans[j].ParentID != "" })
	var changes []Change
	copies := map[string]map[string]string{} // category id -> account id -> copy id
	accountOf := func(id string) string { return byID[id].AccountID }
	// inAccount returns the id of category id's version in account acc, copying it if needed.
	var inAccount func(id, acc string) string
	inAccount = func(id, acc string) string {
		if accountOf(id) == acc {
			return id
		}
		if cp := copies[id][acc]; cp != "" {
			return cp
		}
		c := byID[id]
		cp := NewID()
		if copies[id] == nil {
			copies[id] = map[string]string{}
		}
		copies[id][acc] = cp
		c.ID, c.AccountID = cp, acc
		if c.ParentID != "" {
			c.ParentID = inAccount(c.ParentID, acc)
		}
		byID[cp] = c
		changes = append(changes, Change{Table: "categories", ID: cp, Data: c.Data()})
		return cp
	}
	for _, c := range orphans {
		accts := used[c.ID]
		primary := accs[0].ID
		if len(accts) > 0 {
			primary = accts[0]
		} else if c.ParentID != "" && accountOf(c.ParentID) != "" {
			primary = accountOf(c.ParentID)
		}
		c.AccountID = primary
		byID[c.ID] = c
		if c.ParentID != "" {
			c.ParentID = inAccount(c.ParentID, primary)
		}
		changes = append(changes, Change{Table: "categories", ID: c.ID, Data: c.Data()})
		for _, a := range accts[min(1, len(accts)):] {
			cp := inAccount(c.ID, a)
			txs, _, err := s.Transactions(TxFilter{CategoryIDs: []string{c.ID}, AccountIDs: []string{a}, Limit: 1 << 30})
			if err != nil {
				return err
			}
			for _, t := range txs {
				t.CategoryID = cp
				changes = append(changes, Change{Table: "transactions", ID: t.ID, Data: t.Data()})
			}
		}
	}
	return s.PutMany(changes)
}
