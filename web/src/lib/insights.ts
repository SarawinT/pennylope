// Things worth pointing out about spending: a group well above its usual pace, the month as a whole running
// high or low, an expense far bigger than usual for its category, and days in a row with no spending.
// Pure functions over plain expense records, so they can be tested without the app's data.
import { addDays, daysBetween } from './dates.ts';

/** One expense: a positive amount in minor units, its category and group keys. */
export interface Exp { id: string; date: string; amount: number; cat: string; group: string }
export interface Period { from: string; to: string }

/** A group spending well above what you'd usually have spent by this day of the month. */
export interface Spike { group: string; now: number; usual: number; pct: number }
/** The whole month so far against the usual by this day: pct is +0.25 for 25% more. */
export interface Pace { now: number; usual: number; pct: number }
/** An expense several times the usual size for its category. */
export interface BigOne { tx: Exp; usual: number; times: number }

const sum = (xs: Exp[]) => xs.reduce((s, e) => s + e.amount, 0);
const within = (e: Exp, from: string, to: string) => e.date >= from && e.date <= to;
function median(xs: number[]) {
  const s = xs.slice().sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * This month so far ([cur.from, today]) against the same stretch of each earlier month (from its first day,
 * just as many days in). Needs a week of this month and spending in at least two earlier months; otherwise null.
 */
export function compareMonth(exps: Exp[], cur: Period, prev: Period[], today: string) {
  const end = today < cur.to ? today : cur.to, days = daysBetween(cur.from, end);
  if (days < 6) return null;
  const windows = prev.map(p => { const to = addDays(p.from, days); return { from: p.from, to: to < p.to ? to : p.to }; });
  const earlier = windows.map(w => exps.filter(e => within(e, w.from, w.to))).filter(xs => xs.length);
  if (earlier.length < 2) return null;
  const nowExps = exps.filter(e => within(e, cur.from, end));
  const usualTotal = earlier.reduce((s, xs) => s + sum(xs), 0) / earlier.length, nowTotal = sum(nowExps);
  const pace: Pace | null = usualTotal > 0 && Math.abs(nowTotal / usualTotal - 1) >= 0.15
    ? { now: nowTotal, usual: usualTotal, pct: nowTotal / usualTotal - 1 } : null;

  // the group furthest above its usual, when it's at least 30% up and the extra is a noticeable share of spending
  const byGroup = (xs: Exp[]) => { const m = new Map<string, number>(); for (const e of xs) m.set(e.group, (m.get(e.group) || 0) + e.amount); return m; };
  const nowBy = byGroup(nowExps), earlierBy = earlier.map(byGroup);
  let spike: Spike | null = null;
  for (const [group, now] of nowBy) {
    const seen = earlierBy.filter(m => m.has(group)).length;
    if (seen < 2) continue; // only groups you spend on regularly
    const usual = earlierBy.reduce((s, m) => s + (m.get(group) || 0), 0) / earlierBy.length;
    if (now >= usual * 1.3 && now - usual >= usualTotal * 0.05 && (!spike || now - usual > spike.now - spike.usual)) spike = { group, now, usual, pct: now / usual - 1 };
  }
  return { pace, spike };
}

/**
 * The expense in the last week furthest above the usual size for its category (the median over the half year
 * before it), when it's at least 3 times that and a noticeable amount: 2% or more of a usual month's spending.
 */
export function bigExpense(exps: Exp[], today: string, monthlyUsual: number): BigOne | null {
  const weekAgo = addDays(today, -6), halfYear = addDays(weekAgo, -183);
  const past = new Map<string, number[]>();
  for (const e of exps) if (e.date >= halfYear && e.date < weekAgo) (past.get(e.cat) || past.set(e.cat, []).get(e.cat)!).push(e.amount);
  let best: BigOne | null = null;
  for (const e of exps) {
    if (e.date < weekAgo || e.date > today) continue;
    const xs = past.get(e.cat);
    if (!xs || xs.length < 3) continue;
    const usual = median(xs), times = e.amount / usual;
    if (usual > 0 && times >= 3 && e.amount >= monthlyUsual * 0.02 && (!best || times > best.times)) best = { tx: e, usual, times };
  }
  return best;
}

/**
 * Days in a row up to today with no spending (0 if there was some today). Only counted for someone who logs
 * spending on most days, so a quiet stretch means a real no-spend streak and not a gap in logging.
 */
export function noSpendStreak(exps: Exp[], today: string) {
  const days = new Set(exps.map(e => e.date));
  let n = 0;
  while (n < 60 && !days.has(addDays(today, -n))) n++;
  if (n < 2) return 0;
  const from = addDays(today, -n - 30), to = addDays(today, -n - 1);
  let active = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (days.has(d)) active++;
  return active >= 18 ? n : 0;
}
