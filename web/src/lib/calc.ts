// Amount fields take simple sums: "10+10", "120x3", "1,500/4" (also × ÷ −).
// Normal precedence; a trailing operator is ignored. NaN when it doesn't parse.

export const TRAIL_OP = /[-+*/x×÷−]+$/i;

export function calc(src: unknown): number {
  const s = String(src ?? '').replace(/[,\s฿$]/g, '').replace(TRAIL_OP, '').replace(/[x×]/gi, '*').replace(/÷/g, '/').replace(/[−–]/g, '-');
  const toks = s.match(/\d+\.?\d*|\.\d+|[-+*/]|./g) || [];
  let i = 0;
  const num = () => {
    let neg = false;
    while (toks[i] === '-' || toks[i] === '+') neg = (toks[i++] === '-') !== neg;
    const t = toks[i++];
    return t && /^(\d+\.?\d*|\.\d+)$/.test(t) ? (neg ? -1 : 1) * parseFloat(t) : NaN;
  };
  const term = () => {
    let v = num();
    while (toks[i] === '*' || toks[i] === '/') { const op = toks[i++], r = num(); v = op === '*' ? v * r : v / r; }
    return v;
  };
  let v = term();
  while (toks[i] === '+' || toks[i] === '-') { const op = toks[i++], r = term(); v = op === '+' ? v + r : v - r; }
  return toks.length && i === toks.length && Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN;
}

/** The amount typed in a field, in major units (NaN if it isn't one). */
export const parseAmount = calc;

/** A plain decimal kept at full precision (share counts, unit prices): 0 when blank, NaN when it isn't a number. */
export function parseDecimal(src: string) {
  const s = src.replace(/[,\s฿$]/g, '');
  if (!s) return 0;
  return /^(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : NaN;
}

/** True when the text is a sum to work out rather than a plain number. */
export const hasOp = (v: string) => /[\d.]\s*[-+*/x×÷−]\s*[\d.]/i.test(v);
