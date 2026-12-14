// A stock account's holdings, built from its trades (transactions with a symbol).
// Cost uses the average-cost method: a buy adds its amount and shares; a sell takes its shares out
// at the average cost so far, and what it got above that (shares × sell price) is realized profit.
// Symbols with no share counts (e.g. mutual funds recorded by amount only) are tracked by money
// alone: buys add, sells take away.
import type { Transaction } from '../types.ts';

export interface Holding {
  symbol: string;
  /** Shares held; null when the symbol's trades have no share counts. */
  shares: number | null;
  /** Cost of what's still held, in minor units. */
  cost: number;
  /** Cost per share in major units; null without share counts. */
  avgCost: number | null;
  /** Profit (or loss, < 0) taken by selling, in minor units. */
  realized: number;
  buys: number;
  sells: number;
  first: string;
  last: string;
}

export interface Portfolio {
  /** Still held, the biggest cost first. */
  open: Holding[];
  /** Sold out, the latest first. */
  closed: Holding[];
  /** Cost of everything still held, in minor units. */
  invested: number;
  /** Realized profit over all sells, in minor units. */
  realized: number;
}

const DUST = 1e-7; // fewer shares than this left after a sell: sold out

/** Trades in date order (entry order within a day), up to and including `until`. */
function trades(txs: readonly Transaction[], until = '9999-12-31') {
  return txs.filter(t => t.symbol && !t.transfer_id && t.date <= until)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.created_at || 0) - (b.created_at || 0));
}

export function portfolio(txs: readonly Transaction[], until?: string): Portfolio {
  const list = trades(txs, until);
  const counted = new Set(list.filter(t => (t.quantity || 0) > 0).map(t => t.symbol!));
  const by = new Map<string, Holding>();
  for (const t of list) {
    const sym = t.symbol!;
    let h = by.get(sym);
    if (!h) by.set(sym, h = { symbol: sym, shares: counted.has(sym) ? 0 : null, cost: 0, avgCost: null, realized: 0, buys: 0, sells: 0, first: t.date, last: t.date });
    const q = t.quantity || 0;
    if (h.shares !== null) {
      if (q <= 0) continue; // e.g. a "Sell Profit" entry: the sell itself carries the trade
      h.last = t.date;
      if (t.amount > 0) { h.shares += q; h.cost += t.amount; h.buys++; continue; }
      const sold = Math.min(q, h.shares), basis = h.shares > 0 ? h.cost * (sold / h.shares) : 0;
      const proceeds = t.price ? q * t.price * 100 : -t.amount;
      h.realized += proceeds - basis;
      h.cost -= basis;
      h.shares -= sold;
      h.sells++;
      if (h.shares < DUST) { h.shares = 0; h.cost = 0; }
    } else {
      h.last = t.date;
      h.cost += t.amount;
      if (t.amount > 0) h.buys++; else h.sells++;
      if (h.cost <= 0) h.cost = 0;
    }
  }
  const all = [...by.values()].map(h => ({ ...h, cost: Math.round(h.cost), realized: Math.round(h.realized), avgCost: h.shares ? h.cost / h.shares / 100 : null }));
  const isOpen = (h: Holding) => (h.shares === null ? h.cost > 0 : h.shares > 0);
  const open = all.filter(isOpen).sort((a, b) => b.cost - a.cost || a.symbol.localeCompare(b.symbol));
  const closed = all.filter(h => !isOpen(h)).sort((a, b) => b.last.localeCompare(a.last));
  return {
    open, closed,
    invested: open.reduce((s, h) => s + h.cost, 0),
    realized: all.reduce((s, h) => s + h.realized, 0),
  };
}

/** A market price, as the PC's /api/quotes gives it. */
export interface Quote { symbol: string; price: number; currency: string; time: number }

export interface Valued extends Holding {
  /** Latest price (major units); null without a quote in the account's currency. */
  price: number | null;
  /** shares × price, in minor units; null without a price. */
  value: number | null;
  /** value − cost, in minor units; null without a price. */
  unrealized: number | null;
}

export interface Valuation {
  holdings: Valued[];
  /** Market value of the holdings that have a price, in minor units. */
  value: number;
  /** What those priced holdings cost, in minor units. */
  pricedCost: number;
  unrealized: number;
  /** How many open holdings have a price. */
  priced: number;
}

/** The open holdings at market prices. A quote in another currency than the account's is ignored. */
export function valuation(p: Portfolio, quotes: ReadonlyMap<string, Quote>, currency: string): Valuation {
  const holdings = p.open.map((h): Valued => {
    const q = quotes.get(h.symbol);
    if (h.shares === null || !q || q.currency !== currency) return { ...h, price: null, value: null, unrealized: null };
    const value = Math.round(h.shares * q.price * 100);
    return { ...h, price: q.price, value, unrealized: value - h.cost };
  });
  const priced = holdings.filter(h => h.value !== null);
  const value = priced.reduce((s, h) => s + h.value!, 0), pricedCost = priced.reduce((s, h) => s + h.cost, 0);
  return { holdings, value, pricedCost, unrealized: value - pricedCost, priced: priced.length };
}
