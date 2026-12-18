// The main currency and exchange rates into it. A rate is the one you set in Settings, else the market's
// (asked of the PC with the stock prices, e.g. "USDTHB=X"), else the last market rate this device saw.
import { fxSymbol } from '../lib/networth.ts';
import * as db from './db.ts';
import { data } from './derived.ts';
import { prices } from './quotes.ts';

const SAVED = 'fxSaved';

/** The currency net worth is shown in: the one chosen in Settings, else the one your accounts use most. */
export const mainCurrency = () => db.get('settings', 'main_currency')?.value || data().currencies[0] || 'THB';

/** Rates you set yourself, by pair ("USDTHB": 34.5): main-currency units per unit. */
export function ownRates(): Record<string, number> {
  try { return JSON.parse(db.get('settings', 'fx_rates')?.value || '{}'); } catch { return {}; }
}
export async function setOwnRate(pair: string, rate: number | null) {
  const all = ownRates();
  if (rate && rate > 0) all[pair] = rate; else delete all[pair];
  await db.put('settings', 'fx_rates', { value: JSON.stringify(all) });
}

function saved(): Record<string, { rate: number; time: number }> {
  try { return JSON.parse(localStorage.getItem(SAVED) || '{}'); } catch { return {}; }
}

export interface Rate { rate: number; source: 'own' | 'market' | 'saved'; time: number }

/** How many units of `main` one unit of `cur` is worth, and where that comes from; null when nothing is known. */
export function rateFor(cur: string, main = mainCurrency()): Rate | null {
  const pair = cur + main, own = ownRates()[pair];
  if (own > 0) return { rate: own, source: 'own', time: 0 };
  const q = prices.quotes.get(fxSymbol(cur, main));
  if (q && q.price > 0 && q.currency === main) return { rate: q.price, source: 'market', time: q.time };
  const s = saved()[pair];
  return s ? { rate: s.rate, source: 'saved', time: s.time } : null;
}

/** Keep the market rates just checked, for when the PC can't be reached. */
export function saveMarketRates(curs: string[], main = mainCurrency()) {
  const s = saved();
  for (const c of curs) {
    const q = prices.quotes.get(fxSymbol(c, main));
    if (q && q.price > 0 && q.currency === main) s[c + main] = { rate: q.price, time: q.time };
  }
  localStorage.setItem(SAVED, JSON.stringify(s));
}

/** The other currencies your open accounts use. */
export const foreignCurrencies = (main = mainCurrency()) =>
  [...new Set(data().accounts.filter(a => !a.archived && a.currency !== main).map(a => a.currency))];
