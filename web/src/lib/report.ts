// The week, month and year statements on Reports: the period and what it's compared with, sums by group and
// category, the biggest changes, a start-to-end balance walk, a day-by-day spend map and the period's records.
// Pure functions over plain records, so they can be tested without the app's data.
import { addDays, addMonths, daysBetween, parseDay } from './dates.ts';
import { periodEnd, periodOf, periodStart } from './period.ts';

/**
 * One transaction of the scoped account. flow: counts as income or expense (not a transfer, not left out of
 * reports, in the category filter if any). The rest only move the balance (start-to-end walk).
 */
export interface Rec { id: string; date: string; amount: number; cat: string; group: string; note: string; flow: boolean }
export interface Span { from: string; to: string }
/** n counts every transaction; ni and ne only the income or the expense ones. */
export interface Sums { inc: number; exp: number; n: number; ni: number; ne: number }
export interface PeriodSums extends Sums { net: number; byGroup: Map<string, Sums>; byCat: Map<string, Sums> }

/** A week is seven days from its start day (Sunday or Monday), named by its first day ("YYYY-MM-DD"); a month "YYYY-MM" is a budgeting month; a year "YYYY" is twelve of them. */
export type Mode = 'week' | 'month' | 'year';
/** prev: the period before. yoy: the same month a year earlier (months only). avg: the average of earlier periods (4 weeks, 12 months, or every earlier year). */
export type Cmp = 'prev' | 'yoy' | 'avg';

// ---- periods --------------------------------------------------------------------------------

/** The first day of the week holding a date (the week's name), with weeks starting on weekday `weekStart` (0 Sunday, 1 Monday). */
export const weekOf = (date: string, weekStart = 0) => addDays(date, -((parseDay(date).getDay() - weekStart + 7) % 7));

/** The budgeting months of a period: one for a month, twelve (YYYY-01 … YYYY-12) for a year. */
export const monthsOf = (mode: 'month' | 'year', period: string) => mode === 'month' ? [period] : Array.from({ length: 12 }, (_, i) => addMonths(`${period}-01`, i));

/** A week, month or year as dates, with budgeting months starting on startDay. */
export function spanOf(mode: Mode, period: string, startDay: number): Span {
  if (mode === 'week') return { from: period, to: addDays(period, 6) };
  const ms = monthsOf(mode, period);
  return { from: periodStart(ms[0], startDay), to: periodEnd(ms[ms.length - 1], startDay) };
}

/** The period holding a date. */
export const periodFor = (mode: Mode, date: string, startDay: number, weekStart = 0) => { if (mode === 'week') return weekOf(date, weekStart); const m = periodOf(date, startDay); return mode === 'month' ? m : m.slice(0, 4); };

export const stepPeriod = (mode: Mode, period: string, n: number) =>
  mode === 'week' ? addDays(period, 7 * n) : mode === 'month' ? addMonths(period, n) : String(+period + n);

/**
 * The periods `period` is compared with, newest first. avg takes up to 12 earlier months (or every earlier year)
 * that start on or after `first`, the first day with data; the others never more than one period.
 */
export function comparePeriods(mode: Mode, period: string, cmp: Cmp, first: string, startDay: number): string[] {
  if (cmp === 'yoy' && mode === 'month') return [addMonths(period, -12)];
  if (cmp !== 'avg') return [stepPeriod(mode, period, -1)];
  const out: string[] = [];
  for (let p = stepPeriod(mode, period, -1); out.length < (mode === 'week' ? 4 : mode === 'month' ? 12 : 100); p = stepPeriod(mode, p, -1)) {
    if (spanOf(mode, p, startDay).to < first) break;
    out.push(p);
  }
  return out;
}

/**
 * Like for like: while `span` is still running (today inside it), it counts up to today and every compared span
 * only as many days in. `days` is how many days in that is (null when the period is over).
 */
export function clip(span: Span, cmp: Span[], today: string): { span: Span; cmp: Span[]; days: number | null } {
  if (today < span.from || today >= span.to) return { span, cmp, days: null };
  const days = daysBetween(span.from, today);
  return { span: { from: span.from, to: today }, cmp: cmp.map(c => { const to = addDays(c.from, days); return { from: c.from, to: to < c.to ? to : c.to }; }), days: days + 1 };
}

// ---- sums -----------------------------------------------------------------------------------

const add = (m: Map<string, Sums>, k: string, amount: number) => {
  const e = m.get(k) || { inc: 0, exp: 0, n: 0, ni: 0, ne: 0 };
  if (amount > 0) { e.inc += amount; e.ni++; } else { e.exp -= amount; e.ne++; }
  e.n++;
  m.set(k, e);
};

/** Income and expense in [from, to], by group and by category. */
export function sumSpan(recs: readonly Rec[], { from, to }: Span): PeriodSums {
  let inc = 0, exp = 0, n = 0, ni = 0, ne = 0;
  const byGroup = new Map<string, Sums>(), byCat = new Map<string, Sums>();
  for (const r of recs) {
    if (!r.flow || r.date < from || r.date > to) continue;
    n++;
    if (r.amount > 0) { inc += r.amount; ni++; } else { exp -= r.amount; ne++; }
    add(byGroup, r.group, r.amount);
    add(byCat, r.cat, r.amount);
  }
  return { inc, exp, net: inc - exp, n, ni, ne, byGroup, byCat };
}

/** The average of several periods' sums (an empty list averages to zero). */
export function average(list: readonly PeriodSums[]): PeriodSums {
  const k = list.length || 1, mean = (key: 'byGroup' | 'byCat') => {
    const m = new Map<string, Sums>();
    for (const p of list) for (const [g, s] of p[key]) { const e = m.get(g) || { inc: 0, exp: 0, n: 0, ni: 0, ne: 0 }; e.inc += s.inc; e.exp += s.exp; e.n += s.n; e.ni += s.ni; e.ne += s.ne; m.set(g, e); }
    for (const e of m.values()) { e.inc /= k; e.exp /= k; e.n /= k; e.ni /= k; e.ne /= k; }
    return m;
  };
  const inc = list.reduce((s, p) => s + p.inc, 0) / k, exp = list.reduce((s, p) => s + p.exp, 0) / k;
  const avg = (f: (p: PeriodSums) => number) => list.reduce((s, p) => s + f(p), 0) / k;
  return { inc, exp, net: inc - exp, n: avg(p => p.n), ni: avg(p => p.ni), ne: avg(p => p.ne), byGroup: mean('byGroup'), byCat: mean('byCat') };
}

/** Income kept: net as a share of income (null without income). */
export const savingsRate = (p: Sums) => (p.inc > 0 ? (p.inc - p.exp) / p.inc : null);

/** Change from `before` to `now` as a share of before (null when before is 0). */
export const change = (now: number, before: number) => (before ? (now - before) / Math.abs(before) : null);

// ---- what changed ---------------------------------------------------------------------------

export interface Mover { key: string; now: number; before: number; delta: number; pct: number | null }

/**
 * Groups (or categories) whose income or expense changed most from `before` to `now`: the biggest rises and
 * the biggest falls, at most n each, leaving out changes under 1% of the period's total.
 */
export function movers(now: Map<string, Sums>, before: Map<string, Sums>, kind: 'inc' | 'exp', n = 3) {
  const all: Mover[] = [], total = Math.max(1, [...now.values()].reduce((s, v) => s + v[kind], 0), [...before.values()].reduce((s, v) => s + v[kind], 0));
  for (const key of new Set([...now.keys(), ...before.keys()])) {
    const a = now.get(key)?.[kind] || 0, b = before.get(key)?.[kind] || 0;
    if (Math.abs(a - b) >= total * 0.01 && Math.round(a - b)) all.push({ key, now: a, before: b, delta: a - b, pct: change(a, b) });
  }
  return {
    up: all.filter(m => m.delta > 0).sort((x, y) => y.delta - x.delta).slice(0, n),
    down: all.filter(m => m.delta < 0).sort((x, y) => x.delta - y.delta).slice(0, n),
  };
}

// ---- the balance walk -----------------------------------------------------------------------

export interface Walk { start: number; inc: number; exp: number; other: number; end: number }

/** The balance before `from`, what came in and went out by [from, to], everything else (transfers, rows left out), and the balance at `to`. */
export function walk(recs: readonly Rec[], { from, to }: Span): Walk {
  let start = 0, inc = 0, exp = 0, other = 0;
  for (const r of recs) {
    if (r.date > to) continue;
    if (r.date < from) start += r.amount;
    else if (!r.flow) other += r.amount;
    else if (r.amount > 0) inc += r.amount;
    else exp -= r.amount;
  }
  return { start, inc, exp, other, end: start + inc - exp + other };
}

// ---- days -----------------------------------------------------------------------------------

/** Spending per day in [from, to] (days without any are left out). */
export function dailySpend(recs: readonly Rec[], { from, to }: Span) {
  const m = new Map<string, number>();
  for (const r of recs) if (r.flow && r.amount < 0 && r.date >= from && r.date <= to) m.set(r.date, (m.get(r.date) || 0) - r.amount);
  return m;
}

/** A run of days without spending longer than this is more likely a gap in logging than a no-spend streak. */
export const GAP_DAYS = 14;

/**
 * Days with no spending in [from, to] up to `today`, and the longest run of them. Runs longer than GAP_DAYS
 * aren't counted: they're listed as gaps (probably days nothing was logged), the longest first.
 */
export function noSpend(daily: Map<string, number>, { from, to }: Span, today: string) {
  let days = 0, run = 0, longest = { days: 0, from: '', to: '' };
  const gaps: { days: number; from: string; to: string }[] = [], last = to < today ? to : today;
  const end = (d: string) => {
    if (!run) return;
    const r = { days: run, from: addDays(d, -run), to: addDays(d, -1) };
    if (run > GAP_DAYS) gaps.push(r);
    else { days += run; if (run > longest.days) longest = r; }
    run = 0;
  };
  for (let d = from; d <= last; d = addDays(d, 1)) { if (daily.get(d)) end(d); else run++; }
  end(addDays(last, 1));
  return { days, longest, gaps: gaps.sort((x, y) => y.days - x.days) };
}

/** The note written most often on expenses in [from, to] (case and spacing ignored), at least 3 times. */
export function topNote(recs: readonly Rec[], { from, to }: Span) {
  const m = new Map<string, { note: string; n: number; sum: number }>();
  for (const r of recs) {
    if (!r.flow || r.amount >= 0 || r.date < from || r.date > to || !r.note.trim()) continue;
    const k = r.note.trim().toLowerCase().replace(/\s+/g, ' '), e = m.get(k) || { note: r.note.trim(), n: 0, sum: 0 };
    e.n++; e.sum -= r.amount; m.set(k, e);
  }
  const best = [...m.values()].sort((a, b) => b.n - a.n || b.sum - a.sum)[0];
  return best && best.n >= 3 ? best : null;
}

/** The largest income or expense records in [from, to], biggest first. */
export function largest(recs: readonly Rec[], { from, to }: Span, kind: 'inc' | 'exp', n = 10) {
  return recs.filter(r => r.flow && r.date >= from && r.date <= to && (kind === 'inc' ? r.amount > 0 : r.amount < 0))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, n);
}

/** Buckets for the cash-flow chart: each month of a year, or each day of a month or week. */
export function buckets(mode: Mode, period: string, startDay: number): Span[] {
  if (mode === 'year') return monthsOf(mode, period).map(m => ({ from: periodStart(m, startDay), to: periodEnd(m, startDay) }));
  const { from, to } = spanOf(mode, period, startDay), out: Span[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ from: d, to: d });
  return out;
}

/** CSV with quoting where needed. */
export function csv(rows: (string | number)[][]) {
  return rows.map(r => r.map(v => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n') + '\n';
}
