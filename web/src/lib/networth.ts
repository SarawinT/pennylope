// Net worth: every open account's worth, converted to one main currency. Pure, so it can be tested
// without the app's data.

/** An account's worth, in minor units of its own currency: its balance, plus the unrealized profit of a stock account's priced holdings. */
export interface AccountWorth { id: string; currency: string; worth: number }
export interface WorthRow extends AccountWorth {
  /** Main-currency units per unit of the account's currency (1 for the main one); null without a rate. */
  rate: number | null;
  /** The worth in minor units of the main currency; null without a rate. */
  inMain: number | null;
  /** Its part of the total (0 for an account below zero or without a rate). */
  share: number;
}

/** The accounts in the main currency, biggest first, their total, and the currencies with no rate (left out of the total). */
export function netWorth(accs: readonly AccountWorth[], main: string, rates: ReadonlyMap<string, number>) {
  const rows: WorthRow[] = accs.map(a => {
    const rate = a.currency === main ? 1 : rates.get(a.currency) ?? null;
    return { ...a, rate, inMain: rate === null ? null : Math.round(a.worth * rate), share: 0 };
  });
  const total = rows.reduce((s, r) => s + (r.inMain ?? 0), 0);
  const positive = rows.reduce((s, r) => s + Math.max(0, r.inMain ?? 0), 0);
  for (const r of rows) r.share = positive && r.inMain && r.inMain > 0 ? r.inMain / positive : 0;
  rows.sort((a, b) => (b.inMain ?? -Infinity) - (a.inMain ?? -Infinity));
  const missing = [...new Set(rows.filter(r => r.rate === null).map(r => r.currency))];
  return { rows, total, missing };
}

/** The market symbol for a currency pair, as the price service names it: USD → THB is "USDTHB=X". */
export const fxSymbol = (from: string, to: string) => `${from}${to}=X`;
