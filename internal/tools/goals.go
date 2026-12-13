package tools

// Savings goals. Each goal lives in an account and has one of two modes:
//   - saved: money is set aside inside the account (goal entries). Nothing
//     moves, balances and reports don't change; the goal adds up its entries.
//   - account: the account is kept for this goal and its whole balance is the
//     progress (fill it with transfers).

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"time"

	"pennylope/internal/store"
)

func goalTools() []Tool {
	return []Tool{
		{Name: "list_goals", ReadOnly: true, Description: "Savings goals with progress: saved so far, target, what's left, the deadline, how much to save per month to make it, and what was added this month (months follow the month start day). Also, per account, how much of its balance is set aside for goals.",
			InputSchema: obj(map[string]any{"include_archived": boolean("Also list archived goals")}), handler: listGoals},
		{Name: "create_goal", Description: "Create a savings goal in an account. mode 'saved' (default): money is set aside inside the account with add_to_goal, without moving it. mode 'account': the account's whole balance counts as the goal's progress (for an account kept just for this goal).",
			InputSchema: obj(map[string]any{
				"name": str("Name, e.g. Japan trip"), "target": num("Target amount in the account's currency (major units)"),
				"account":        str("Account the money is kept in (name or id; default: the first account)"),
				"mode":           enum("How progress is measured (default saved)", store.GoalSaved, store.GoalAccount),
				"deadline":       str("Optional target date YYYY-MM-DD"),
				"icon":           str("Emoji icon (default 🎯)"),
				"color":          str("Hex color like #0f8a43"),
				"initial_amount": num("saved mode only: amount already set aside, recorded as the first entry"),
			}, "name", "target"), handler: createGoal},
		{Name: "update_goal", Description: "Change a goal's name, target, deadline, icon, color, account or mode; archive or delete it. Only the fields you pass change.",
			InputSchema: obj(map[string]any{
				"goal": str("Goal name or id"), "name": str("New name"), "target": num("New target"),
				"deadline": str("New deadline YYYY-MM-DD; empty string removes it"), "icon": str("Emoji icon"), "color": str("Hex color"),
				"account": str("Move the goal to another account"), "mode": enum("How progress is measured", store.GoalSaved, store.GoalAccount),
				"archived": boolean("Archive (hide) or unarchive"), "delete": boolean("Delete the goal and its entries"),
			}, "goal"), handler: updateGoal},
		{Name: "add_to_goal", Description: "Set money aside for a goal (positive amount) or take it back out (negative). Only for goals in 'saved' mode; nothing moves between accounts. A goal in 'account' mode grows with its account's balance: use add_transfer into that account instead.",
			InputSchema: obj(map[string]any{
				"goal": str("Goal name or id"), "amount": num("Amount in the goal's currency; negative takes money out"),
				"date": str("Date YYYY-MM-DD (default: today)"), "note": str("Optional note"),
			}, "goal", "amount"), handler: addToGoal},
	}
}

type goalArgs struct {
	Goal          string   `json:"goal"`
	Name          *string  `json:"name"`
	Target        *float64 `json:"target"`
	Account       *string  `json:"account"`
	Mode          *string  `json:"mode"`
	Deadline      *string  `json:"deadline"`
	Icon          *string  `json:"icon"`
	Color         *string  `json:"color"`
	Archived      *bool    `json:"archived"`
	Delete        bool     `json:"delete"`
	InitialAmount *float64 `json:"initial_amount"`
}

func findGoal(s *store.Store, ref string) (store.Goal, error) {
	ref = strings.TrimSpace(ref)
	gs, err := s.Goals()
	if err != nil {
		return store.Goal{}, err
	}
	var names []string
	for _, g := range gs {
		if g.ID == ref || strings.EqualFold(g.Name, ref) {
			return g, nil
		}
		names = append(names, g.Name)
	}
	if len(names) == 0 {
		return store.Goal{}, fmt.Errorf("no goal named %q; there are no goals yet (create_goal)", ref)
	}
	return store.Goal{}, fmt.Errorf("no goal named %q; available: %s", ref, strings.Join(names, ", "))
}

func checkGoal(g store.Goal) error {
	if strings.TrimSpace(g.Name) == "" {
		return fmt.Errorf("name is required")
	}
	if g.Target <= 0 {
		return fmt.Errorf("target must be more than 0")
	}
	if g.Mode != store.GoalSaved && g.Mode != store.GoalAccount {
		return fmt.Errorf("mode must be %q or %q", store.GoalSaved, store.GoalAccount)
	}
	if g.Deadline != "" {
		if err := validDate(g.Deadline); err != nil {
			return err
		}
	}
	return nil
}

// goalStatus is a goal's progress as list_goals reports it.
type goalStatus struct {
	ID             string   `json:"id"`
	Name           string   `json:"name"`
	Icon           string   `json:"icon"`
	Account        string   `json:"account"`
	Currency       string   `json:"currency"`
	Mode           string   `json:"mode"`
	Target         float64  `json:"target"`
	Saved          float64  `json:"saved"`
	Remaining      float64  `json:"remaining"`
	Percent        float64  `json:"percent"`
	Reached        bool     `json:"reached"`
	Deadline       string   `json:"deadline,omitempty"`
	MonthsLeft     *int     `json:"months_left,omitempty"`
	PerMonth       *float64 `json:"per_month_needed,omitempty"`
	AddedThisMonth float64  `json:"added_this_month"`
	LeftThisMonth  *float64 `json:"still_to_add_this_month,omitempty"`
	Archived       bool     `json:"archived,omitempty"`
}

// beforeThisMonth is the day before the current budgeting month: money saved
// before the goal existed counts toward it, but not toward this month's pace.
func beforeThisMonth(s *store.Store) string {
	d := s.MonthStartDay()
	from, _, _ := store.PeriodRange(store.PeriodOf(today(), d), d)
	t, _ := time.Parse("2006-01-02", from)
	return t.AddDate(0, 0, -1).Format("2006-01-02")
}

// monthIndex turns "YYYY-MM" into a month count, for differences.
func monthIndex(m string) int {
	var y, mo int
	fmt.Sscanf(m, "%d-%d", &y, &mo)
	return y*12 + mo - 1
}

func goalStatuses(s *store.Store, gs []store.Goal) ([]goalStatus, error) {
	accs, err := s.Accounts()
	if err != nil {
		return nil, err
	}
	acc := map[string]store.Account{}
	for _, a := range accs {
		acc[a.ID] = a
	}
	entries, err := s.GoalEntries("")
	if err != nil {
		return nil, err
	}
	startDay := s.MonthStartDay()
	cur := store.PeriodOf(today(), startDay)
	from, to, _ := store.PeriodRange(cur, startDay)
	saved, added := map[string]int64{}, map[string]int64{}
	for _, e := range entries {
		saved[e.GoalID] += e.Amount
		if e.Date >= from && e.Date <= to {
			added[e.GoalID] += e.Amount
		}
	}
	// account mode: this month's net change of the account, transfers included
	accAdded := map[string]int64{}
	txs, _, err := s.Transactions(store.TxFilter{From: from, To: to, Limit: 1 << 30})
	if err != nil {
		return nil, err
	}
	for _, t := range txs {
		accAdded[t.AccountID] += t.Amount
	}
	out := []goalStatus{}
	for _, g := range gs {
		a := acc[g.AccountID]
		progress, addedNow := saved[g.ID], added[g.ID]
		if g.Mode == store.GoalAccount {
			progress, addedNow = a.Balance, accAdded[g.AccountID]
		}
		rem := g.Target - progress
		if rem < 0 {
			rem = 0
		}
		st := goalStatus{ID: g.ID, Name: g.Name, Icon: g.Icon, Account: a.Name, Currency: a.Currency, Mode: g.Mode,
			Target: toMajor(g.Target), Saved: toMajor(progress), Remaining: toMajor(rem), Reached: progress >= g.Target,
			Deadline: g.Deadline, AddedThisMonth: toMajor(addedNow), Archived: g.Archived}
		if g.Target > 0 {
			st.Percent = math.Round(float64(progress)/float64(g.Target)*1000) / 10
		}
		if g.Deadline != "" && !st.Reached {
			n := monthIndex(store.PeriodOf(g.Deadline, startDay)) - monthIndex(cur) + 1
			if n < 0 {
				n = 0
			}
			st.MonthsLeft = &n
			if n > 0 {
				// spread what was still needed when this month began over the months left
				startRem := g.Target - (progress - addedNow)
				per := float64(startRem) / float64(n)
				left := math.Max(0, per-float64(addedNow))
				pm, lm := math.Round(per)/100, math.Round(left)/100
				st.PerMonth, st.LeftThisMonth = &pm, &lm
			}
		}
		out = append(out, st)
	}
	return out, nil
}

func listGoals(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		IncludeArchived bool `json:"include_archived"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	gs, err := s.Goals()
	if err != nil {
		return nil, err
	}
	var shown []store.Goal
	for _, g := range gs {
		if !g.Archived || a.IncludeArchived {
			shown = append(shown, g)
		}
	}
	st, err := goalStatuses(s, shown)
	if err != nil {
		return nil, err
	}
	// set-aside money per account, against its balance
	type aside struct {
		Account  string  `json:"account"`
		Currency string  `json:"currency"`
		Balance  float64 `json:"balance"`
		SetAside float64 `json:"set_aside"`
		Free     float64 `json:"free"`
		Warning  string  `json:"warning,omitempty"`
	}
	all, _ := goalStatuses(s, gs)
	sum := map[string]float64{}
	for _, g := range all {
		if g.Mode == store.GoalSaved && !g.Archived {
			sum[g.Account] += g.Saved
		}
	}
	var asides []aside
	accs, _ := s.Accounts()
	for _, ac := range accs {
		v, ok := sum[ac.Name]
		if !ok {
			continue
		}
		x := aside{ac.Name, ac.Currency, toMajor(ac.Balance), math.Round(v*100) / 100, math.Round((toMajor(ac.Balance)-v)*100) / 100, ""}
		if x.Free < 0 {
			x.Warning = "more is set aside for goals than the account holds"
		}
		asides = append(asides, x)
	}
	return map[string]any{"goals": st, "set_aside_by_account": asides}, nil
}

func createGoal(s *store.Store, raw json.RawMessage) (any, error) {
	var a goalArgs
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	if a.Goal != "" || a.Delete || a.Archived != nil {
		return nil, fmt.Errorf("goal, delete and archived are for update_goal")
	}
	if a.Name == nil || a.Target == nil {
		return nil, fmt.Errorf("name and target are required")
	}
	if id, _ := s.FindGoal(*a.Name); id != "" {
		return nil, fmt.Errorf("a goal named %q already exists", strings.TrimSpace(*a.Name))
	}
	ref := ""
	if a.Account != nil {
		ref = *a.Account
	}
	accID, err := accountOrFirst(s, ref)
	if err != nil {
		return nil, err
	}
	gs, _ := s.Goals()
	g := store.Goal{ID: store.NewID(), Name: strings.TrimSpace(*a.Name), Icon: "🎯", Color: "#0f8a43", AccountID: accID, Mode: store.GoalSaved,
		Target: toMinor(math.Abs(*a.Target)), Sort: int64(len(gs))}
	if a.Mode != nil {
		g.Mode = *a.Mode
	}
	if a.Deadline != nil {
		g.Deadline = strings.TrimSpace(*a.Deadline)
	}
	if a.Icon != nil && strings.TrimSpace(*a.Icon) != "" {
		g.Icon = strings.TrimSpace(*a.Icon)
	}
	if a.Color != nil && *a.Color != "" {
		g.Color = *a.Color
	}
	if err := checkGoal(g); err != nil {
		return nil, err
	}
	changes := []store.Change{{Table: "goals", ID: g.ID, Data: g.Data()}}
	if a.InitialAmount != nil && *a.InitialAmount != 0 {
		if g.Mode != store.GoalSaved {
			return nil, fmt.Errorf("initial_amount is only for goals in saved mode; an account-mode goal starts from the account's balance")
		}
		e := store.GoalEntry{GoalID: g.ID, Date: beforeThisMonth(s), Amount: toMinor(*a.InitialAmount), Note: "Starting amount"}
		changes = append(changes, store.Change{Table: "goal_entries", ID: store.NewID(), Data: e.Data()})
	}
	if err := s.PutMany(changes); err != nil {
		return nil, err
	}
	st, err := goalStatuses(s, []store.Goal{g})
	if err != nil {
		return nil, err
	}
	return st[0], nil
}

func updateGoal(s *store.Store, raw json.RawMessage) (any, error) {
	var a goalArgs
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	if a.InitialAmount != nil {
		return nil, fmt.Errorf("initial_amount is for create_goal; use add_to_goal")
	}
	g, err := findGoal(s, a.Goal)
	if err != nil {
		return nil, err
	}
	if a.Delete {
		es, err := s.GoalEntries(g.ID)
		if err != nil {
			return nil, err
		}
		changes := []store.Change{{Table: "goals", ID: g.ID, Deleted: true, Data: g.Data()}}
		for _, e := range es {
			changes = append(changes, store.Change{Table: "goal_entries", ID: e.ID, Deleted: true, Data: e.Data()})
		}
		return map[string]any{"deleted": g.Name, "entries_deleted": len(es)}, s.PutMany(changes)
	}
	if a.Name != nil {
		name := strings.TrimSpace(*a.Name)
		if id, _ := s.FindGoal(name); id != "" && id != g.ID {
			return nil, fmt.Errorf("a goal named %q already exists", name)
		}
		g.Name = name
	}
	if a.Target != nil {
		g.Target = toMinor(math.Abs(*a.Target))
	}
	if a.Deadline != nil {
		g.Deadline = strings.TrimSpace(*a.Deadline)
	}
	if a.Icon != nil && strings.TrimSpace(*a.Icon) != "" {
		g.Icon = strings.TrimSpace(*a.Icon)
	}
	if a.Color != nil && *a.Color != "" {
		g.Color = *a.Color
	}
	if a.Mode != nil {
		g.Mode = *a.Mode
	}
	if a.Archived != nil {
		g.Archived = *a.Archived
	}
	if a.Account != nil {
		id, err := resolve(s, "accounts", *a.Account)
		if err != nil {
			return nil, err
		}
		g.AccountID = id
	}
	if err := checkGoal(g); err != nil {
		return nil, err
	}
	if _, err := s.Put("goals", g.ID, g.Data(), false); err != nil {
		return nil, err
	}
	st, err := goalStatuses(s, []store.Goal{g})
	if err != nil {
		return nil, err
	}
	return st[0], nil
}

func addToGoal(s *store.Store, raw json.RawMessage) (any, error) {
	var a struct {
		Goal   string  `json:"goal"`
		Amount float64 `json:"amount"`
		Date   string  `json:"date"`
		Note   string  `json:"note"`
	}
	if err := decode(raw, &a); err != nil {
		return nil, err
	}
	g, err := findGoal(s, a.Goal)
	if err != nil {
		return nil, err
	}
	if g.Mode != store.GoalSaved {
		acc, _ := accountByID(s, g.AccountID)
		return nil, fmt.Errorf("goal %q follows the balance of account %q; move money into it with add_transfer", g.Name, acc.Name)
	}
	if a.Amount == 0 {
		return nil, fmt.Errorf("amount must not be 0")
	}
	if a.Date == "" {
		a.Date = today()
	}
	if err := validDate(a.Date); err != nil {
		return nil, err
	}
	e := store.GoalEntry{GoalID: g.ID, Date: a.Date, Amount: toMinor(a.Amount), Note: strings.TrimSpace(a.Note)}
	id := store.NewID()
	if _, err := s.Put("goal_entries", id, e.Data(), false); err != nil {
		return nil, err
	}
	st, err := goalStatuses(s, []store.Goal{g})
	if err != nil {
		return nil, err
	}
	return map[string]any{"entry_id": id, "goal": st[0]}, nil
}
