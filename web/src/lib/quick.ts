// Quick-add: one line like "lunch 120", "grab 85 yesterday", "+42000 salary" or "ข้าว 50 เมื่อวาน" read into an
// amount, a date, maybe an account, and the note left over (the category comes from past notes, elsewhere).
import { calc } from './calc.ts';
import { addDays, parseDay } from './dates.ts';

export interface Quick {
  /** Major units, or null when no amount was found. */
  amount: number | null;
  /** True when the amount was written with a plus sign: income. */
  income: boolean;
  date: string;
  /** The words that set the date ("yesterday"), or '' for today by default. */
  dateText: string;
  /** The id of an account named in the text, or ''. */
  account: string;
  /** Paid with a credit card: the id of one named in the text, '*' for just "card" / "บัตร" (the account's card), or ''. */
  card: string;
  note: string;
}

const esc = (s: string) => s.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LEAD = '(?:(?:from|on|with|via|using|by|paid with|จาก|ใช้|รูด|จ่ายด้วย)\\s+)?';
/** Take the first of `names` found in `s` out of it; its id, or ''. */
function takeName(s: { v: string }, items: { id: string; name: string }[]) {
  for (const a of items.slice().sort((x, y) => y.name.length - x.name.length)) {
    const name = esc(a.name);
    const re = new RegExp(`\\s${LEAD}${name}(?=\\s)`, 'i');
    if (name && re.test(s.v)) { s.v = s.v.replace(re, ' '); return a.id; }
  }
  return '';
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const CURRENCY_WORDS = /^(baht|bht|thb|usd|บาท|บ\.?|฿|\$)$/i;
// "120", "1,200.50", "฿85", "85฿", "1.5k", "120+58", "3x40"; not "7-11" or "3/12"
const AMOUNT = /^[+]?[฿$]?\d[\d,]*(\.\d+)?(k|[฿$]|บาท)?([+x×*]\d[\d,]*(\.\d+)?)*$/i;

const weekdayOf = (w: string) => WEEKDAYS.findIndex(d => w.startsWith(d) && w.length <= 9);
const monthOf = (w: string) => (w.length >= 3 ? MONTHS.findIndex(m => w.startsWith(m) && m.length <= w.length && w.length <= 9) : -1);

/** The date `day` of month `mon` (0-based) on or before today: in this year, or last year if that's still ahead. */
function pastDate(day: number, mon: number, today: string) {
  const t = parseDay(today);
  for (const y of [t.getFullYear(), t.getFullYear() - 1]) {
    const d = new Date(y, mon, day);
    if (d.getMonth() !== mon) return '';
    const s = `${y}-${String(mon + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (s <= today) return s;
  }
  return '';
}

/** Read a quick-add line. `accounts` lets an account name in the text pick the account ("taxi 80 wallet"), and
 * `cards` a credit card ("shoes 1200 ktc"); "card" or "บัตร" alone means paid by card. */
export function parseQuick(text: string, today: string, accounts: { id: string; name: string }[] = [], cards: { id: string; name: string }[] = []): Quick {
  // Thai words are often typed against the number: "ข้าว50", "50บาท" (Thai letters only: not the ฿ sign)
  let s = ` ${text.normalize('NFKC').replace(/([ก-ฺเ-๛])(\d)/g, '$1 $2').replace(/(\d)([ก-ฺเ-๛])/g, '$1 $2').trim()} `;
  const box = { v: s };
  // cards first: a card's name can contain a word that is also an account's
  let card = takeName(box, cards);
  if (!card) {
    const any = new RegExp(`\\s${LEAD}(?:credit\\s+card|card|บัตรเครดิต|รูดบัตร|บัตร)(?=\\s)`, 'i');
    if (any.test(box.v)) { card = '*'; box.v = box.v.replace(any, ' '); }
  }
  const account = takeName(box, accounts);
  s = box.v;
  const words = s.trim().split(/\s+/).filter(Boolean);
  const used = new Set<number>();
  let date = '', dateText = '';
  const setDate = (d: string, idx: number[]) => { if (!date && d) { date = d; dateText = idx.map(i => words[i]).join(' '); idx.forEach(i => used.add(i)); } };

  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase().replace(/[,.]$/, ''), next = (words[i + 1] || '').toLowerCase(), prev = (words[i - 1] || '').toLowerCase();
    if (/^(today|tdy|วันนี้)$/.test(w)) setDate(today, [i]);
    else if (/^(yesterday|yday|ytd|เมื่อวาน|เมื่อวานนี้)$/.test(w)) setDate(addDays(today, -1), [i]);
    else if (/^(เมื่อวานซืน)$/.test(w)) setDate(addDays(today, -2), [i]);
    else if (/^\d{4}-\d{2}-\d{2}$/.test(w) && w <= today) setDate(w, [i]);
    else if (/^\d{1,2}$/.test(w) && /^(days?|d)$/.test(next) && words[i + 2]?.toLowerCase() === 'ago') setDate(addDays(today, -Number(w)), [i, i + 1, i + 2]);
    else if (weekdayOf(w) >= 0 && /^[a-z]+$/.test(w)) {
      const back = (parseDay(today).getDay() - weekdayOf(w) + 7) % 7 || (prev === 'last' ? 7 : 0);
      setDate(addDays(today, -back), prev === 'last' ? [i - 1, i] : [i]);
    } else if (monthOf(w) >= 0 && /^[a-z]+$/.test(w)) {
      // "dec 3" or "3 dec"
      if (/^\d{1,2}(st|nd|rd|th)?$/.test(next)) setDate(pastDate(parseInt(next), monthOf(w), today), [i, i + 1]);
      else if (/^\d{1,2}(st|nd|rd|th)?$/.test(prev) && !used.has(i - 1)) setDate(pastDate(parseInt(prev), monthOf(w), today), [i - 1, i]);
    }
  }

  // the amount: the last number-like word not used for the date (prices usually come after the item)
  let amount: number | null = null, income = false;
  for (let i = words.length - 1; i >= 0 && amount === null; i--) {
    if (used.has(i) || !AMOUNT.test(words[i])) continue;
    const w = words[i], k = /k$/i.test(w), v = calc(w.replace(/k$/i, '').replace(/บาท$/, ''));
    if (!(v > 0)) continue;
    amount = Math.round((k ? v * 1000 : v) * 100) / 100;
    income = w.startsWith('+');
    used.add(i);
    if (CURRENCY_WORDS.test(words[i + 1] || '')) used.add(i + 1);
    if (CURRENCY_WORDS.test(words[i - 1] || '')) used.add(i - 1);
  }
  const note = words.filter((_, i) => !used.has(i)).join(' ').replace(/^(for|on|at)\s+/i, '').replace(/\s+(for|on|at)$/i, '').trim();
  return { amount, income, date: date || today, dateText, account, card, note };
}
