// Calendar dates as "YYYY-MM-DD" strings and months as "YYYY-MM", in local time.

export const pad = (n: number) => String(n).padStart(2, '0');
export const dstr = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => dstr(new Date());
export const ym = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
/** Parse "YYYY-MM-DD" as local midnight. */
export const parseDay = (s: string) => new Date(s + 'T00:00');
export function addMonths(m: string, n: number) {
  const [y, mo] = m.split('-').map(Number);
  return ym(new Date(y, mo - 1 + n, 1));
}
export function addDays(s: string, n: number) {
  const d = parseDay(s);
  d.setDate(d.getDate() + n);
  return dstr(d);
}
export const daysBetween = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 864e5);

export const shortDate = (s: string) => parseDay(s).toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
export function monthLabel(m: string, short = false) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-US', short ? { month: 'short', year: '2-digit' } : { month: 'long', year: 'numeric' });
}
/** "Today · Sun, Dec 13", "Yesterday · …", or just the date (with the year if it isn't this year). */
export function dayLabel(d: string) {
  const [y, m, dd] = d.split('-').map(Number);
  const dt = new Date(y, m - 1, dd);
  const yest = dstr(new Date(Date.now() - 864e5));
  const prefix = d === today() ? 'Today · ' : d === yest ? 'Yesterday · ' : '';
  return prefix + dt.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: dt.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
