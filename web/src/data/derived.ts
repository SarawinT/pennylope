// Lookups and groupings computed from the synced rows, memoized until the data changes.
import * as db from './db.ts';
import type { Account, Budget, Card, Category, Goal, GoalEntry, Transaction } from '../types.ts';

export interface TreeRow { c: Category; depth: 0 | 1 }

export interface Derived {
  /** Accounts in their display order. */
  accounts: Account[];
  categories: Category[];
  acc: Map<string, Account>;
  cat: Map<string, Category>;
  /** Newest day first; within a day, the most recently added first. */
  txs: Transaction[];
  /** Transactions per category id. */
  usage: Map<string, number>;
  /** Balance per account id. */
  balance: Map<string, number>;
  /** Currencies in use, the most used first. */
  currencies: string[];
  budgets: Budget[];
  /** Group id → its sub-categories. */
  kids: Map<string, Category[]>;
  /** The group a category rolls up into (itself if top-level). */
  groupOf(id: string): string;
  /** Every top-level category followed by its children. */
  tree: TreeRow[];
  /** Each account has its own categories; reports combine same-named ones by key (lower-case name). */
  ckey(id: string): string;
  /** The key of the category's group. */
  gkey(id: string): string;
  /** Key → the most used category with that name (for its icon and colour). */
  rep: Map<string, Category>;
  /** Group key → keys of its sub-categories. */
  kidKeys: Map<string, Set<string>>;
  /** Transfer id → its legs, money out first. */
  legs: Map<string, Transaction[]>;
  /** Goals in display order (archived last). */
  goals: Goal[];
  /** Goal id → its entries, newest first. */
  goalEntries: Map<string, GoalEntry[]>;
  /** Credit cards, open ones first. */
  cards: Card[];
  card: Map<string, Card>;
}

let memoV = -1;
let memo: Derived;

export function data(): Derived {
  if (memoV === db.getVersion()) return memo;
  memoV = db.getVersion();
  const accounts = db.all('accounts').slice().sort((a, b) => ((a.sort ?? 0) - (b.sort ?? 0)) || a.name.localeCompare(b.name));
  const categories = db.all('categories').slice().sort((a, b) => a.name.localeCompare(b.name));
  const acc = new Map(accounts.map(a => [a.id, a]));
  const cat = new Map(categories.map(c => [c.id, c]));
  const txs = db.all('transactions').slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created_at || 0) - (a.created_at || 0)));
  const usage = new Map<string, number>(), balance = new Map<string, number>(), curCount = new Map<string, number>();
  for (const t of txs) {
    usage.set(t.category_id, (usage.get(t.category_id) || 0) + 1);
    balance.set(t.account_id, (balance.get(t.account_id) || 0) + t.amount);
    const c = acc.get(t.account_id)?.currency || 'THB';
    curCount.set(c, (curCount.get(c) || 0) + 1);
  }
  const currencies = [...new Set(accounts.map(a => a.currency))].sort((a, b) => (curCount.get(b) || 0) - (curCount.get(a) || 0));

  // category groups (one level)
  const kids = new Map<string, Category[]>();
  for (const c of categories) {
    const p = c.parent_id && c.parent_id !== c.id ? cat.get(c.parent_id) : null;
    if (p && !p.parent_id) {
      if (!kids.has(p.id)) kids.set(p.id, []);
      kids.get(p.id)!.push(c);
    }
  }
  const groupOf = (id: string) => {
    const c = cat.get(id);
    const p = c?.parent_id ? cat.get(c.parent_id) : undefined;
    return p && !p.parent_id ? p.id : id;
  };
  const tree: TreeRow[] = [];
  for (const c of categories) {
    if (groupOf(c.id) !== c.id) continue;
    tree.push({ c, depth: 0 });
    for (const k of kids.get(c.id) || []) tree.push({ c: k, depth: 1 });
  }

  const ckey = (id: string) => (cat.get(id)?.name || '').toLowerCase();
  const gkey = (id: string) => ckey(groupOf(id));
  const rep = new Map<string, Category>();
  for (const c of categories) {
    const k = c.name.toLowerCase(), r = rep.get(k);
    if (!r || (usage.get(c.id) || 0) > (usage.get(r.id) || 0)) rep.set(k, c);
  }
  const kidKeys = new Map<string, Set<string>>();
  for (const [pid, ks] of kids) {
    const g = ckey(pid);
    if (!kidKeys.has(g)) kidKeys.set(g, new Set());
    for (const k of ks) if (ckey(k.id) !== g) kidKeys.get(g)!.add(ckey(k.id));
  }

  const legs = new Map<string, Transaction[]>();
  for (const t of txs) if (t.transfer_id) { if (!legs.has(t.transfer_id)) legs.set(t.transfer_id, []); legs.get(t.transfer_id)!.push(t); }
  for (const l of legs.values()) l.sort((a, b) => a.amount - b.amount);
  const goals = db.all('goals').slice().sort((a, b) => (+!!a.archived - +!!b.archived) || ((a.sort ?? 0) - (b.sort ?? 0)) || a.name.localeCompare(b.name));
  const goalEntries = new Map<string, GoalEntry[]>();
  for (const e of db.all('goal_entries').slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))) {
    if (!goalEntries.has(e.goal_id)) goalEntries.set(e.goal_id, []);
    goalEntries.get(e.goal_id)!.push(e);
  }

  const cards = db.all('cards').slice().sort((a, b) => (+!!a.archived - +!!b.archived) || ((a.sort ?? 0) - (b.sort ?? 0)) || a.name.localeCompare(b.name));

  memo = { accounts, categories, acc, cat, txs, usage, balance, currencies, budgets: db.all('budgets'), kids, groupOf, tree, ckey, gkey, rep, kidKeys, legs, goals, goalEntries, cards, card: new Map(cards.map(c => [c.id, c])) };
  return memo;
}

/** A category id plus its children's ids (a group includes its sub-categories). */
export const withKidsId = (id: string) => new Set([id, ...(data().kids.get(id) || []).map(k => k.id)]);

/** Ids of every category with this key in any account; a group key includes its sub-categories. */
export const idsFor = (key: string, exact = false) =>
  new Set(data().categories.filter(c => c.name.toLowerCase() === key || (!exact && data().gkey(c.id) === key)).map(c => c.id));

/** Categories without an account (made by an old app version) show in every account. */
export const inAcc = (c: { account_id?: string }, accountId: string) => !c.account_id || c.account_id === accountId;

/** The other leg of a transfer (undefined for income and expense). */
export const peerOf = (t: Transaction) => (t.transfer_id ? data().legs.get(t.transfer_id)?.find(l => l.id !== t.id) : undefined);

/** The currency of a transaction's account. */
export const curOf = (t: Transaction) => data().acc.get(t.account_id)?.currency || 'THB';
