// Income and expense totals, and budgets against what was spent.
import { curOf, data, withKidsId } from './derived.ts';
import { currency, scope } from '../state/scope.ts';
import { monthEnd, monthStart } from '../state/month.ts';
import type { Budget, Category, Transaction } from '../types.ts';

export interface Sums { inc: number; exp: number; n: number }
export interface Totals {
  inc: number;
  exp: number;
  net: number;
  n: number;
  /** By category key. */
  byCat: Map<string, Sums>;
  /** By group key. */
  byGroup: Map<string, Sums>;
}

/**
 * Totals for transactions within [from, to] in a currency, in the scoped account (exclude_report rows left out),
 * optionally only those in a set of category ids.
 */
export function totals(from: string, to: string, cur: string, cats?: Set<string> | null): Totals {
  let inc = 0, exp = 0, n = 0;
  const byCat = new Map<string, Sums>(), byGroup = new Map<string, Sums>(), { ckey, gkey } = data();
  const add = (m: Map<string, Sums>, k: string, t: Transaction) => {
    const e = m.get(k) || { inc: 0, exp: 0, n: 0 };
    if (t.amount > 0) e.inc += t.amount; else e.exp -= t.amount;
    e.n++;
    m.set(k, e);
  };
  const sc = scope();
  for (const t of data().txs) {
    if (t.date < from || t.date > to || t.exclude_report || t.transfer_id || curOf(t) !== cur || (sc && t.account_id !== sc) || (cats && !cats.has(t.category_id))) continue;
    n++;
    if (t.amount > 0) inc += t.amount; else exp -= t.amount;
    add(byCat, ckey(t.category_id), t);
    add(byGroup, gkey(t.category_id), t);
  }
  return { inc, exp, net: inc - exp, n, byCat, byGroup };
}

export interface BudgetStatus {
  b: Budget;
  c: Category;
  spent: number;
  /** Share of the budget spent (1 = all of it). */
  p: number;
  cur: string;
}

/** Spent against budget b in month m, leaving out one transaction (the one being edited). */
export function spentFor(b: Budget, m: string, exceptId = '') {
  const ids = withKidsId(b.category_id), from = monthStart(m), to = monthEnd(m);
  let s = 0;
  for (const t of data().txs) if (t.id !== exceptId && t.amount < 0 && !t.exclude_report && !t.transfer_id && t.date >= from && t.date <= to && ids.has(t.category_id)) s -= t.amount;
  return s;
}

/** Each budget in the scoped account with what was spent in month m, worst first. */
export function budgetStatus(m: string): BudgetStatus[] {
  const { budgets, cat, acc } = data(), sc = scope();
  const rows: BudgetStatus[] = [];
  for (const b of budgets) {
    const c = cat.get(b.category_id);
    if (!c || (sc && c.account_id !== sc)) continue;
    const spent = spentFor(b, m);
    rows.push({ b, c, spent, p: b.amount ? spent / b.amount : 0, cur: (c.account_id && acc.get(c.account_id)?.currency) || currency() });
  }
  return rows.sort((a, b) => b.p - a.p);
}

/** The budget that covers a category (its own, or its group's). */
export function budgetFor(catId: string): Budget | null {
  const { budgets, groupOf } = data();
  return budgets.find(b => b.category_id === catId) || budgets.find(b => b.category_id === groupOf(catId)) || null;
}
