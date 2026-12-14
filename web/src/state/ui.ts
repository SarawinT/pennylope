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
}

export type ReportPreset = 'this-month' | 'last-month' | '3-months' | '12-months' | 'this-year' | 'last-year' | 'all' | 'custom';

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
  report: { preset: ReportPreset; from: string; to: string; category: string; exactCat?: boolean };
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
}

export const ui: UIState = {
  month: '',
  budgetMonth: '',
  currency: null,
  tx: { mode: 'month', from: '', to: '', q: '', category: '', type: '', limit: 200 },
  report: { preset: 'this-month', from: '', to: '', category: '' },
  catType: 'expense',
  catAccount: '',
  expanded: new Set(),
  cleanup: [],
  logs: false,
  pennyDraft: null,
  pennyMood: 'hello',
};

/** Show transactions in a date range (from a chart, a breakdown or the briefing). */
export function showTxRange(from: string, to: string, filter: Partial<TxFilter> = {}) {
  Object.assign(ui.tx, { mode: 'range', from, to, category: '', exactCat: false, q: '', type: '', limit: 200, symbol: '' }, filter);
  location.hash = '#/transactions';
}
