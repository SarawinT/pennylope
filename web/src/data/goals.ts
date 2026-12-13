// Savings goals: progress, pace against the deadline, and money set aside per account.
// Mirrors goalStatuses in internal/tools/goals.go, so Claude and the app tell the same story.
import { data } from './derived.ts';
import { monthEnd, monthOf, monthStart, thisMonth } from '../state/month.ts';
import type { Goal } from '../types.ts';

export interface GoalStatus {
  g: Goal;
  cur: string;
  /** Saved so far (saved mode: its entries; account mode: the account's balance). */
  progress: number;
  /** Added this budgeting month (account mode: the account's net change, transfers included). */
  added: number;
  /** What's left to reach the target (0 once reached). */
  rem: number;
  /** Share of the target reached, 0..1+. */
  p: number;
  reached: boolean;
  /** Budgeting months from this one to the deadline's, both counted; null without a deadline. */
  monthsLeft: number | null;
  /** What to save each month to make the deadline, spread from where this month began. */
  perMonth: number | null;
  /** Of perMonth, what's still to add this month. */
  leftNow: number | null;
  /** The deadline has passed without reaching the target. */
  overdue: boolean;
}

const monthIndex = (m: string) => { const [y, mo] = m.split('-').map(Number); return y * 12 + mo - 1; };

export function goalStatus(g: Goal): GoalStatus {
  const { acc, balance, goalEntries, txs } = data(), m = thisMonth(), from = monthStart(m), to = monthEnd(m);
  const cur = acc.get(g.account_id)?.currency || 'THB';
  let progress = 0, added = 0;
  if (g.mode === 'account') {
    progress = balance.get(g.account_id) || 0;
    for (const t of txs) if (t.account_id === g.account_id && t.date >= from && t.date <= to) added += t.amount;
  } else {
    for (const e of goalEntries.get(g.id) || []) {
      progress += e.amount;
      if (e.date >= from && e.date <= to) added += e.amount;
    }
  }
  const reached = g.target > 0 && progress >= g.target, rem = Math.max(0, g.target - progress);
  let monthsLeft: number | null = null, perMonth: number | null = null, leftNow: number | null = null;
  if (g.deadline && !reached) {
    monthsLeft = Math.max(0, monthIndex(monthOf(g.deadline)) - monthIndex(m) + 1);
    if (monthsLeft > 0) {
      perMonth = Math.round((g.target - (progress - added)) / monthsLeft);
      leftNow = Math.max(0, perMonth - added);
    }
  }
  return { g, cur, progress, added, rem, p: g.target ? progress / g.target : 0, reached, monthsLeft, perMonth, leftNow, overdue: monthsLeft === 0 };
}

/** Live goals (in the given account, or all), not archived unless asked. */
export function goalStatuses(accountId = '', archived = false): GoalStatus[] {
  return data().goals.filter(g => (archived || !g.archived) && (!accountId || g.account_id === accountId)).map(goalStatus);
}

/** Money set aside for saved-mode goals in an account (what's promised, not moved). */
export function setAside(accountId: string) {
  let s = 0;
  for (const st of goalStatuses(accountId)) if (st.g.mode === 'saved') s += st.progress;
  return s;
}
