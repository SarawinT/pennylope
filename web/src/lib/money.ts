// Money formatting. Amounts are in minor units (satang, cents).

const formatters = new Map<string, Intl.NumberFormat>();

/** "Hide amounts": amounts show as their currency sign and dots (฿•••••) while this says so (components/privacy.ts:
 * on Overview only, when switched on). */
let hiddenNow: () => boolean = () => false;
export const setAmountsHidden = (when: boolean | (() => boolean)) => { hiddenNow = typeof when === 'function' ? when : () => when; };
const DOTS = '•••••';

export interface MoneyOptions {
  /** Show + for positive amounts. */
  sign?: boolean;
  /** Round to whole units. */
  noCents?: boolean;
}

export function money(minor: number, cur = 'THB', opts: MoneyOptions = {}) {
  const key = cur + (opts.sign ? 's' : '') + (opts.noCents ? 'n' : '');
  let f = formatters.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, currencyDisplay: 'narrowSymbol', signDisplay: opts.sign ? 'exceptZero' : 'auto', minimumFractionDigits: opts.noCents ? 0 : 2, maximumFractionDigits: opts.noCents ? 0 : 2 });
    } catch {
      f = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }); // unknown currency code
    }
    formatters.set(key, f);
  }
  if (hiddenNow()) return f.formatToParts(0).filter(p => p.type === 'currency').map(p => p.value).join('') + DOTS;
  return f.format(minor / 100);
}

/** A share count or unit price: up to `digits` decimals, trailing zeros dropped (1,234.5, 0.0817). */
export function decimal(v: number, digits = 6) {
  return v.toLocaleString('en-US', { maximumFractionDigits: digits });
}

/** Compact axis label: 1.5k, 2M. */
export function short(v: number) {
  if (hiddenNow()) return v ? '•••' : '0';
  const a = Math.abs(v);
  return (v < 0 ? '-' : '') + (a >= 1e6 ? +(a / 1e6).toFixed(1) + 'M' : a >= 1e3 ? +(a / 1e3).toFixed(1) + 'k' : String(Math.round(a)));
}
