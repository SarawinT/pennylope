// Market prices for stock symbols, asked of the PC (which asks the price service) only when a page
// that shows them is entered, or when Refresh is pressed: never on a timer.
import { api } from './db.ts';
import type { Quote } from './portfolio.ts';

export const prices = {
  quotes: new Map<string, Quote>(),
  /** Symbols with no price, and why (unknown symbol, not a ticker…). */
  missing: new Map<string, string>(),
  /** When prices were last checked (ms), 0 = never. */
  at: 0,
  loading: false,
  /** Why the last check failed ('' = it didn't), e.g. the PC can't be reached. */
  error: '',
};

// Entering a page (or switching account) makes the next page that needs prices check them again.
let stale = true;
addEventListener('hashchange', () => { stale = true; });
export function pricesStale() { stale = true; }

/** Ask for prices now; resolves once they're in (or the check failed). fresh skips the PC's minute cache. */
export async function loadPrices(symbols: string[], fresh = false) {
  if (!symbols.length) return;
  prices.loading = true;
  try {
    const r = await api(`/api/quotes?symbols=${encodeURIComponent(symbols.join(','))}${fresh ? '&fresh=1' : ''}`);
    const body: { quotes: Record<string, Quote>; missing: Record<string, string>; time: number } = await r.json();
    for (const s of symbols) { prices.quotes.delete(s); prices.missing.delete(s); }
    for (const [s, q] of Object.entries(body.quotes || {})) prices.quotes.set(s, q);
    for (const [s, why] of Object.entries(body.missing || {})) prices.missing.set(s, why);
    prices.at = body.time || Date.now();
    prices.error = '';
  } catch (e) {
    prices.error = e instanceof Error ? e.message : String(e);
  } finally {
    prices.loading = false;
  }
}

/**
 * Called by a page each time it's drawn: checks prices when the page was just entered (or a symbol
 * is new), and returns the check to wait for, or null when there's nothing to do. A failed check
 * isn't retried until the page is entered again or Refresh is pressed.
 */
export function needPrices(symbols: string[]): Promise<void> | null {
  if (!pricesDue(symbols)) return null;
  stale = false;
  return loadPrices(symbols);
}

/** Would needPrices check now? (Pages show "checking prices" from the first draw.) */
export function pricesDue(symbols: string[]) {
  const unknown = symbols.some(s => !prices.quotes.has(s) && !prices.missing.has(s));
  return !prices.loading && symbols.length > 0 && (stale || (unknown && !prices.error));
}
