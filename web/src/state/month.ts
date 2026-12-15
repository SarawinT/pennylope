// Budgeting months with the user's start-day setting (see lib/period.ts for the rule).
import * as db from '../data/db.ts';
import { addMonths, daysBetween, today } from '../lib/dates.ts';
import { clampStartDay, periodEnd, periodOf, periodStart } from '../lib/period.ts';

export const startDay = () => clampStartDay(db.get('settings', 'month_start_day')?.value);
export const monthStart = (m: string) => periodStart(m, startDay());
export const monthEnd = (m: string) => periodEnd(m, startDay());
export const monthOf = (date: string) => periodOf(date, startDay());
export const thisMonth = () => monthOf(today());
/** The weekday weeks start on: 0 Sunday (the default) or 1 Monday. */
export const weekStart = () => (db.get('settings', 'week_start_day')?.value === '1' ? 1 : 0);

/** Share of month m that has passed (1 for past months). */
export function monthFrac(m: string) {
  if (m !== thisMonth()) return 1;
  const from = monthStart(m), to = monthEnd(m);
  return (daysBetween(from, today()) + 1) / (daysBetween(from, to) + 1);
}

/** The budgeting months that overlap [from, to]. */
export function monthsBetween(from: string, to: string) {
  const out: string[] = [];
  let m = monthOf(from);
  const last = monthOf(to);
  while (m <= last && out.length < 400) { out.push(m); m = addMonths(m, 1); }
  return out;
}
