// The synced records, as the app sees them: a row's data plus its id.
// Amounts are in minor units (satang, cents); dates are "YYYY-MM-DD".

/** saving: everyday money (income and expenses); stock: holds stocks. */
export type AccountType = 'saving' | 'stock';

export const ACCOUNT_TYPES: readonly [AccountType, string][] = [['saving', 'Saving Account'], ['stock', 'Stock Account']];

export interface Account {
  id: string;
  name: string;
  currency: string;
  archived?: boolean;
  sort?: number;
  /** Missing on accounts made before types existed: those are saving accounts. */
  type?: AccountType;
}

export type CategoryType = 'expense' | 'income';

export interface Category {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  /** The group this category belongs to ('' or missing = top level). Groups are one level deep. */
  parent_id?: string;
  /** Each account has its own categories; missing on ones made by an old app version (they show everywhere). */
  account_id?: string;
}

export interface Transaction {
  id: string;
  date: string;
  /** Positive = income, negative = expense. */
  amount: number;
  account_id: string;
  category_id: string;
  note?: string;
  exclude_report?: boolean;
  created_at?: number;
  /** Both legs of a transfer between accounts share this id; they have no category and stay out of reports. */
  transfer_id?: string;
  /** Stock accounts: a trade of `quantity` units of `symbol` at `price` each (major units of the account's
   * currency). A positive amount is a buy, a negative one a sell. */
  symbol?: string;
  quantity?: number;
  price?: number;
  /** Paid with this credit card (cards table); '' or missing = not. The money still leaves the account. */
  card_id?: string;
}

/** A credit card used from an account: its statement closes on close_day each month (later days: the month's
 * last day) and is due on the next due_day after that. */
export interface Card {
  id: string;
  name: string;
  account_id: string;
  color: string;
  close_day: number;
  due_day: number;
  /** In the account's currency (minor units); 0 = none set. */
  credit_limit: number;
  /** The last day of the newest statement marked paid ('' = none). */
  paid_until: string;
  archived?: boolean;
  sort?: number;
}

export interface Budget {
  id: string;
  category_id: string;
  /** Monthly limit, in the currency of the category's account. */
  amount: number;
}

/** saved: money set aside inside the account (goal entries); account: the account's whole balance is the progress. */
export type GoalMode = 'saved' | 'account';

/** A savings goal kept in one account; target is in that account's currency. */
export interface Goal {
  id: string;
  name: string;
  icon: string;
  color: string;
  account_id: string;
  mode: GoalMode;
  target: number;
  /** "YYYY-MM-DD" or ''. */
  deadline: string;
  archived?: boolean;
  sort?: number;
}

/** Money set aside for a goal (amount > 0) or taken back (< 0). Nothing moves between accounts. */
export interface GoalEntry {
  id: string;
  goal_id: string;
  date: string;
  amount: number;
  note: string;
}

/** A key/value setting, e.g. id "month_start_day" or "penny". */
export interface Setting {
  id: string;
  value: string;
}

export interface Tables {
  settings: Setting;
  accounts: Account;
  categories: Category;
  budgets: Budget;
  transactions: Transaction;
  goals: Goal;
  goal_entries: GoalEntry;
  cards: Card;
}
export type TableName = keyof Tables;
/** What is stored for a row: everything but its id. */
export type RowData<T extends TableName> = Omit<Tables[T], 'id'>;
/** One write: a row of any table, or its deletion. */
export type Change = { [K in TableName]: { table: K; id: string; data: RowData<K>; deleted?: boolean } }[TableName];

/** A row without its id, ready to be written back. */
export function strip<T extends { id: string }>(row: T): Omit<T, 'id'> {
  const { id: _, ...rest } = row;
  return rest;
}
