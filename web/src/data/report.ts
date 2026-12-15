// The week, month or year statement on Reports, worked out from this device's copy of the scoped account's history
// (the maths is in lib/report.ts). Built once per data version and choice, since the page and its charts share it.
import { addMonths, monthLabel, shortDate, today } from '../lib/dates.ts';
import {
  average, buckets, clip, comparePeriods, dailySpend, monthsOf, noSpend, spanOf, stepPeriod, sumSpan, walk, weekOf,
  type Cmp, type Mode, type PeriodSums, type Rec, type Span, type Walk,
} from '../lib/report.ts';
import { startDay, thisMonth, weekStart } from '../state/month.ts';
import { currency, scope } from '../state/scope.ts';
import { ui } from '../state/ui.ts';
import * as db from './db.ts';
import { data } from './derived.ts';

export interface Statement {
  mode: Mode;
  period: string;
  cur: string;
  /** Narrowed to some categories: breakdowns list categories, not groups. */
  byCat: boolean;
  recs: Rec[];
  /** The whole period, and the part counted (up to today while it runs). */
  span: Span;
  now: Span;
  /** Days counted while the period runs; null once it's over. */
  days: number | null;
  /** What it's compared with: the periods, their whole spans (even while this one runs), a label, and their average. */
  cmpPeriods: string[];
  cmpSpans: Span[];
  cmpLabel: string;
  sums: PeriodSums;
  cmp: PeriodSums;
  /** Chart buckets (months of a year, days of a month or week) with their income and expense, and the compared average per bucket. */
  buckets: Span[];
  inc: number[];
  exp: number[];
  ghostInc: number[];
  ghostExp: number[];
  /** Year: each month's sums (the heatmap). */
  monthSums: PeriodSums[];
  walk: Walk;
  daily: Map<string, number>;
  noSpend: ReturnType<typeof noSpend>;
  /** Trend for the stat cards: the 12 weeks or months up to this one, or the year's months. */
  trend: PeriodSums[];
}

/** The statement's period: the chosen one, else the current week, month or year. */
export const statementPeriod = (mode: Mode) =>
  mode === 'week' ? weekOf(ui.report.week || today(), weekStart()) : mode === 'month' ? (ui.report.month || thisMonth()) : (ui.report.year || thisMonth().slice(0, 4));

/** "Week of 2026-12-14", "December 2026", "2026"; short: "Wk 12-14", "Dec 26", "2026". */
export const periodName = (mode: Mode, period: string, short = false) =>
  mode === 'week' ? (short ? `Wk ${period.slice(5)}` : `Week of ${shortDate(period)}`) : mode === 'month' ? monthLabel(period, short) : period;

export function cmpLabel(mode: Mode, cmp: Cmp, periods: string[]) {
  if (!periods.length) return 'nothing earlier';
  if (cmp === 'avg') return `${periods.length}-${mode} average`;
  return mode === 'week' ? 'the week before' : mode === 'month' ? monthLabel(periods[0]) : periods[0];
}

/** Every transaction of the scoped account, oldest first; flow says if it counts as income or expense here. */
function records(cats: Set<string> | null): Rec[] {
  const { txs, ckey, gkey } = data(), sc = scope(), out: Rec[] = [];
  for (let i = txs.length - 1; i >= 0; i--) {
    const t = txs[i];
    if (sc && t.account_id !== sc) continue;
    out.push({ id: t.id, date: t.date, amount: t.amount, cat: ckey(t.category_id), group: gkey(t.category_id), note: t.note || '',
      flow: !t.transfer_id && !t.exclude_report && (!cats || cats.has(t.category_id)) });
  }
  return out;
}

let memoKey = '', memo: Statement;

/** The statement Reports shows, or (with `at`) one for a given period and comparison, e.g. Penny's recap of last month. */
export function statement(mode: Mode, cats: Set<string> | null, at?: { period: string; cmp: Cmp }): Statement {
  const want = at?.cmp ?? ui.report.cmp;
  const period = at?.period ?? statementPeriod(mode), cmp = mode !== 'month' && want === 'yoy' ? 'prev' : want, sd = startDay(), day = today();
  const key = [db.getVersion(), mode, period, cmp, scope(), cats ? [...cats].sort().join() : '', sd, day].join('|');
  if (key === memoKey) return memo;

  const recs = records(cats), first = recs.find(r => r.flow)?.date || day;
  const span = spanOf(mode, period, sd);
  const cmpPeriods = comparePeriods(mode, period, cmp, first, sd);
  // this period up to today, against the whole earlier ones: a bill paid late last month still counts
  const cmpSpans = cmpPeriods.map(p => spanOf(mode, p, sd)), c = clip(span, cmpSpans, day);
  const sums = sumSpan(recs, c.span), cmpSums = average(cmpSpans.map(s => sumSpan(recs, s)));

  // per-day income and expense, so the chart buckets add up quickly
  const dayInc = new Map<string, number>(), dayExp = new Map<string, number>();
  for (const r of recs) if (r.flow) { const m = r.amount > 0 ? dayInc : dayExp; m.set(r.date, (m.get(r.date) || 0) + Math.abs(r.amount)); }
  const sumDays = (m: Map<string, number>, s: Span) => { let v = 0; for (const [d, x] of m) if (d >= s.from && d <= s.to) v += x; return v; };
  const bs = buckets(mode, period, sd), cmpBuckets = cmpPeriods.map(p => buckets(mode, p, sd));
  const ghost = (m: Map<string, number>) => bs.map((_, i) => { const xs = cmpBuckets.map(b => b[i]).filter(Boolean); return xs.length ? xs.reduce((s, b) => s + sumDays(m, b), 0) / xs.length : 0; });

  const trendSpans = mode === 'week' ? Array.from({ length: 12 }, (_, i) => spanOf('week', stepPeriod('week', period, i - 11), sd))
    : (mode === 'month' ? Array.from({ length: 12 }, (_, i) => addMonths(period, i - 11)) : monthsOf(mode, period)).map(m => spanOf('month', m, sd));
  const daily = dailySpend(recs, span);

  memo = {
    mode, period, cur: currency(), byCat: !!cats, recs, span, now: c.span, days: c.days,
    cmpPeriods, cmpSpans, cmpLabel: cmpLabel(mode, cmp, cmpPeriods), sums, cmp: cmpSums,
    buckets: bs, inc: bs.map(b => sumDays(dayInc, b)), exp: bs.map(b => sumDays(dayExp, b)), ghostInc: ghost(dayInc), ghostExp: ghost(dayExp),
    monthSums: mode === 'year' ? bs.map(b => sumSpan(recs, b)) : [],
    walk: walk(recs, c.span), daily, noSpend: noSpend(daily, span, day),
    trend: trendSpans.filter(t => t.from <= day && t.to >= first).map(t => sumSpan(recs, t)),
  };
  memoKey = key;
  return memo;
}

/** Net per earlier period, oldest first, for Penny's "first year in the red since…". */
export function history(s: Statement, n: number) {
  const sd = startDay(), out: { period: string; net: number; exp: number }[] = [];
  const first = s.recs.find(r => r.flow)?.date || today();
  for (let p = stepPeriod(s.mode, s.period, -1), i = 0; i < n; p = stepPeriod(s.mode, p, -1), i++) {
    const span = spanOf(s.mode, p, sd);
    if (span.to < first) break;
    const x = sumSpan(s.recs, span);
    out.unshift({ period: p, net: x.net, exp: x.exp });
  }
  return out;
}
