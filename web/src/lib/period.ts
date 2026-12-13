// Budgeting months. A month "YYYY-MM" is one budgeting period. With start day d > 1 it runs from day d to
// day d-1 of the next calendar month and is named after the month holding most of its days (d = 25:
// 25 Nov – 24 Dec is December; d = 5: 5 Dec – 4 Jan is December). Same rule as the server
// (internal/store/period.go). These take the start day as an argument; state/month.ts supplies the setting.
import { addMonths, dstr, pad } from './dates.ts';

/** The start-day setting as a day 1–28 (anything else means calendar months). */
export const clampStartDay = (v: unknown) => Math.min(28, Math.max(1, parseInt(String(v), 10) || 1));

export function periodStart(m: string, startDay: number) {
  return startDay === 1 ? m + '-01' : `${addMonths(m, startDay > 15 ? -1 : 0)}-${pad(startDay)}`;
}

export function periodEnd(m: string, startDay: number) {
  if (startDay === 1) {
    const [y, mo] = m.split('-').map(Number);
    return dstr(new Date(y, mo, 0));
  }
  return `${addMonths(m, startDay > 15 ? 0 : 1)}-${pad(startDay - 1)}`;
}

/** The budgeting month a date falls in. */
export function periodOf(date: string, startDay: number) {
  const base = date.slice(0, 7), day = +date.slice(8, 10);
  if (startDay > 15 && day >= startDay) return addMonths(base, 1);
  if (startDay > 1 && startDay <= 15 && day < startDay) return addMonths(base, -1);
  return base;
}
