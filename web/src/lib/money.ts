// Money formatting. Amounts are in minor units (satang, cents).

const formatters = new Map<string, Intl.NumberFormat>();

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
  return f.format(minor / 100);
}

/** Compact axis label: 1.5k, 2M. */
export function short(v: number) {
  const a = Math.abs(v);
  return (v < 0 ? '-' : '') + (a >= 1e6 ? +(a / 1e6).toFixed(1) + 'M' : a >= 1e3 ? +(a / 1e3).toFixed(1) + 'k' : String(Math.round(a)));
}
