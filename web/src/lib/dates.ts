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

/** Every date the app shows is "YYYY-MM-DD"; this is the one place that says so. */
export const shortDate = (s: string) => s.slice(0, 10);
/** "Sun 2026-12-13": the date with its short weekday. */
export const weekdayDate = (s: string) => `${parseDay(s).toLocaleDateString('en-US', { weekday: 'short' })} ${shortDate(s)}`;
/** A timestamp as "YYYY-MM-DD HH:mm", in local time. */
export const dateTime = (t: string | number | Date) => { const d = new Date(t); return `${dstr(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export function monthLabel(m: string, short = false) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-US', short ? { month: 'short', year: '2-digit' } : { month: 'long', year: 'numeric' });
}
/** "Today · Sun 2026-12-13", "Yesterday · …", or just "Sun 2026-12-13". */
export function dayLabel(d: string) {
  const yest = dstr(new Date(Date.now() - 864e5));
  const prefix = d === today() ? 'Today · ' : d === yest ? 'Yesterday · ' : '';
  return prefix + weekdayDate(d);
}

/** "2026-1-5", "2026/01/05" or "20260105" as "2026-01-05"; '' for empty; null when it isn't a real date. */
export function tidyDate(s: string): string | null {
  s = s.trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})[-/.\s]?(\d{1,2})[-/.\s]?(\d{1,2})$/);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}
