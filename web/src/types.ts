// The synced records, as the app sees them: a row's data plus its id.
// Amounts are in minor units (satang, cents); dates are "YYYY-MM-DD".

export interface Account {
  id: string;
  name: string;
  currency: string;
  archived?: boolean;
  sort?: number;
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
}

export interface Budget {
  id: string;
  category_id: string;
  /** Monthly limit, in the currency of the category's account. */
  amount: number;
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
