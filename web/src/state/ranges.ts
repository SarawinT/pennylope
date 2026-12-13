// The date ranges the Transactions and Reports pages show.
import { data } from '../data/derived.ts';
import { addMonths, today } from '../lib/dates.ts';
import { monthEnd, monthStart, thisMonth } from './month.ts';
import { ui } from './ui.ts';

export type Range = [from: string, to: string];

export function txRange(): Range {
  const f = ui.tx;
  if (f.mode === 'month') return [monthStart(ui.month), monthEnd(ui.month)];
  if (f.mode === 'range') return [f.from || '0000-00-00', f.to || '9999-99-99'];
  return ['0000-00-00', '9999-99-99'];
}

export function reportRange(): Range {
  const r = ui.report, m = thisMonth(), y = new Date().getFullYear();
  switch (r.preset) {
    case 'this-month': return [monthStart(m), monthEnd(m)];
    case 'last-month': return [monthStart(addMonths(m, -1)), monthEnd(addMonths(m, -1))];
    case '3-months': return [monthStart(addMonths(m, -2)), monthEnd(m)];
    case '12-months': return [monthStart(addMonths(m, -11)), monthEnd(m)];
    case 'this-year': return [`${y}-01-01`, `${y}-12-31`];
    case 'last-year': return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    case 'all': { const t = data().txs; return [t.length ? t[t.length - 1].date : today(), t.length ? t[0].date : today()]; }
    case 'custom': return [r.from || today(), r.to || today()];
  }
}
