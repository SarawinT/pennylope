// Penny's recap of the month (and, after the last month of a year, the year) that just ended: the first cards
// of her briefing for the first days of the new month, each opening that period's statement on Reports.
// Once dismissed or opened, a recap stays away (unlike other cards, which come back the next day).
import { onClick } from '../app/actions.ts';
import { statement, type Statement } from '../data/report.ts';
import { addDays, addMonths, monthLabel, today } from '../lib/dates.ts';
import { esc } from '../lib/dom.ts';
import { money } from '../lib/money.ts';
import { change, movers, savingsRate } from '../lib/report.ts';
import { data } from '../data/derived.ts';
import { monthStart, thisMonth } from '../state/month.ts';
import { openStatement } from '../state/ui.ts';
import type { Mood } from './avatar.ts';

/** How many days into a new month the recap is shown. */
export const RECAP_DAYS = 5;
const SEEN = 'recapSeen';

export interface RecapItem { key: string; em: string; text: string; cta: string; mood: Mood }

export function recapSeen(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN) || '[]')); } catch { return new Set(); }
}
export function markRecapSeen(key: string) {
  const s = recapSeen().add(key);
  localStorage.setItem(SEEN, JSON.stringify([...s].slice(-24)));
}

/** "down 32% on October 2026", "about the same as 2025", or '' with nothing to compare. */
function vs(s: Statement, now: number, before: number) {
  if (!s.cmpPeriods.length || !before) return '';
  const p = change(now, before)!;
  return Math.abs(p) < 0.03 ? `about the same as ${s.cmpLabel}` : `${p > 0 ? 'up' : 'down'} ${Math.abs(Math.round(p * 100))}% on ${s.cmpLabel}`;
}

function recapText(s: Statement, what: string) {
  const { sums: a, cmp: b, cur } = s, cash = (v: number) => money(v, cur, { noCents: true }), rate = savingsRate(a);
  const head = a.net >= 0
    ? `${what}: you earned ${cash(a.inc)}, spent ${cash(a.exp)} and kept ${cash(a.net)}${rate !== null ? ` (${Math.round(rate * 100)}%)` : ''}.`
    : `${what}: you spent ${cash(a.exp)} against ${cash(a.inc)} coming in, ${cash(-a.net)} more than you earned.`;
  const v = vs(s, a.exp, b.exp), m = s.cmpPeriods.length ? movers(a.byGroup, b.byGroup, 'exp', 1).up[0] : undefined;
  const jump = m ? ` Biggest jump: ${data().rep.get(m.key)?.name || m.key}, ${money(m.delta, cur, { sign: true, noCents: true })}.` : '';
  return head + (v ? ` Spending was ${v}.` : '') + jump;
}

const moodOf = (s: Statement): Mood => s.sums.net < 0 ? 'shocked' : s.cmpPeriods.length && s.sums.net >= s.cmp.net ? 'happy' : 'noted';

/** The recap cards due today (year first), leaving out ones already seen. */
export function recapItems(): RecapItem[] {
  const m = thisMonth();
  if (today() > addDays(monthStart(m), RECAP_DAYS - 1)) return [];
  const prev = addMonths(m, -1), seen = recapSeen(), out: RecapItem[] = [];
  const add = (mode: 'month' | 'year', period: string, what: string, em: string) => {
    const key = `recap:${period}`;
    if (seen.has(key)) return;
    const s = statement(mode, null, { period, cmp: 'prev' });
    if (!s.sums.n) return; // nothing logged then: nothing to recap
    out.push({ key, em, mood: moodOf(s), text: recapText(s, what),
      cta: `<button class="link" data-action="recap-open" data-mode="${mode}" data-period="${esc(period)}" data-key="${esc(key)}">See the ${mode === 'year' ? `${esc(period)} report` : 'full report'}</button>` });
  };
  if (prev.endsWith('-12')) add('year', prev.slice(0, 4), `${prev.slice(0, 4)} is a wrap`, '🎉');
  add('month', prev, `${monthLabel(prev)} is done`, '🗓');
  return out;
}

onClick('recap-open', el => {
  markRecapSeen(el.dataset.key!);
  openStatement(el.dataset.mode as 'month' | 'year', el.dataset.period!);
});
