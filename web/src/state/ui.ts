// What the user is looking at: chosen months, filters, open panels. Not synced; lost on reload
// except the account scope, which is kept in localStorage (state/scope.ts).
import type { CategoryType } from '../types.ts';
import type { Mood, PennyConfig } from '../penny/avatar.ts';

export type TxMode = 'month' | 'range' | 'all';
export interface TxFilter {
  mode: TxMode;
  from: string;
  to: string;
  q: string;
  /** A category key (lower-case name): matches that category in every account. */
  category: string;
  /** Only that category, not a group's sub-categories. */
  exactCat?: boolean;
  type: '' | 'income' | 'expense' | 'transfer';
  limit: number;
  /** Only trades of this stock symbol ('' or missing = all). */
  symbol?: string;
  /** Only transactions paid with this credit card ('' or missing = all). */
  card?: string;
}

export type ReportPreset = 'this-month' | 'last-month' | '3-months' | '12-months' | 'this-year' | 'last-year' | 'all' | 'custom';
/** Reports: explore any range, or step through month or year statements. */
export type ReportMode = 'explore' | 'week' | 'month' | 'year';

export interface UIState {
  /** The month shown on Overview and Transactions; set on first render, once settings are loaded. */
  month: string;
  budgetMonth: string;
  /** The currency shown while there are no accounts to take it from. */
  currency: string | null;
  /** The account every page is scoped to ('' = all); undefined until read from localStorage. */
  scope?: string;
  tx: TxFilter;
  /** category: a category key ('' = all), as on Transactions; exactCat leaves out a group's sub-categories. */
  report: {
    preset: ReportPreset; from: string; to: string; category: string; exactCat?: boolean;
    mode: ReportMode;
    /** The statement's week (its Monday, "YYYY-MM-DD"), month "YYYY-MM" or year "YYYY" ('' = the current one). */
    week: string; month: string; year: string;
    /** What the statement is compared with: prev | yoy | avg (see lib/report.ts). */
    cmp: 'prev' | 'yoy' | 'avg';
    /** The statement's breakdowns show expense or income. */
    kind: 'exp' | 'inc';
  };
  catType: CategoryType;
  catAccount: string;
  /** Category groups expanded in the breakdowns. */
  expanded: Set<string>;
  /** Run before the next render (chart resize observers). */
  cleanup: (() => void)[];
  logs: boolean;
  /** Penny's look while being customized; null when the customizer is closed. */
  pennyDraft: PennyConfig | null;
  pennyMood: Mood;
  /** The page a click opened Transactions from, and where it was scrolled: Transactions offers the way back. */
  back: { route: string; y: number } | null;
}

export const ui: UIState = {
  month: '',
  budgetMonth: '',
  currency: null,
  tx: { mode: 'month', from: '', to: '', q: '', category: '', type: '', limit: 200 },
  report: { preset: 'this-month', from: '', to: '', category: '', mode: 'explore', week: '', month: '', year: '', cmp: 'prev', kind: 'exp' },
  catType: 'expense',
  catAccount: '',
  expanded: new Set(),
  cleanup: [],
  logs: false,
  pennyDraft: null,
  pennyMood: 'hello',
  back: null,
};

/** The page's route ('' = Overview), as in app/router.ts (kept here so state doesn't import the router). */
const here = () => location.hash.replace(/^#\/?/, '').split('?')[0] || '';

/** Open Reports at a month ("YYYY-MM") or year ("YYYY") statement, compared with the one before. */
export function openStatement(mode: 'week' | 'month' | 'year', period: string) {
  Object.assign(ui.report, { mode, [mode]: period, cmp: 'prev', category: '', exactCat: false });
  localStorage.setItem('reportMode', mode); // as views/reports.ts keeps it
  if (here() === 'reports') dispatchEvent(new HashChangeEvent('hashchange')); // already there: redraw
  else location.hash = '#/reports';
}

/** Open Transactions, remembering the page and scroll position to come back to. */
export function openTransactions() {
  const r = here();
  if (r !== 'transactions') ui.back = { route: r, y: scrollY };
  location.hash = '#/transactions';
}

/** Show transactions in a date range (from a chart, a breakdown or the briefing). */
export function showTxRange(from: string, to: string, filter: Partial<TxFilter> = {}) {
  Object.assign(ui.tx, { mode: 'range', from, to, category: '', exactCat: false, q: '', type: '', limit: 200, symbol: '', card: '' }, filter);
  openTransactions();
}
