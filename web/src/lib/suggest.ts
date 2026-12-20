// Category suggestions from past notes: "dad" → Gifts (used 76 times), Lending (17).
// Pure functions over a list of past entries, so they can be tested without the app's data.

/** One past transaction: its normalized note, the key of its category, and its date. */
export interface Past { note: string; key: string; date: string }
/** A suggested category key with its score and how many past entries back it. */
export interface Suggestion { key: string; score: number; uses: number }

const DAY = 86_400_000;
const ageDays = (date: string, today: string) => Math.max(0, (Date.parse(today) - Date.parse(date)) / DAY);

/** Lowercase, drop numbers and punctuation, collapse spaces: "Lunch 120 (KFC)!" → "lunch kfc". Thai marks are kept. */
export function normNote(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}]+/gu, ' ').trim();
}

/**
 * How well a typed note matches a past note: 4 the same note, 2 one starts with the other
 * ("yogh" → "yoghurt", "youtube premium family share" → "youtube premium family"),
 * 1 every typed word starts a word of the past note ("bread" → "yoghurt bread"), else 0.
 */
export function matchScore(q: string, past: string): number {
  if (!q || !past) return 0;
  if (q === past) return 4;
  if (past.startsWith(q) || (past.length >= 3 && q.startsWith(past + ' '))) return 2;
  const words = past.split(' ');
  return q.split(' ').every(w => words.some(p => p.startsWith(w))) ? 1 : 0;
}

/**
 * Categories for a note, best first. Each matching past entry adds its match score, weighted down as it ages
 * (half the weight after a year), so a habit you changed recently wins. With no note (or just one letter) the
 * suggestions are simply the categories used most in recent weeks.
 */
export function suggest(history: Past[], note: string, today: string, limit = 3): Suggestion[] {
  const q = normNote(note);
  const byKey = new Map<string, Suggestion>();
  const add = (key: string, w: number) => {
    const s = byKey.get(key);
    if (s) { s.score += w; s.uses++; } else byKey.set(key, { key, score: w, uses: 1 });
  };
  if (q.length < 2) {
    for (const p of history) {
      const age = ageDays(p.date, today);
      if (age <= 60) add(p.key, 0.5 ** (age / 21));
    }
  } else {
    for (const p of history) {
      const m = matchScore(q, p.note);
      if (m) add(p.key, m * 0.5 ** (ageDays(p.date, today) / 365));
    }
  }
  return [...byKey.values()].sort((a, b) => b.score - a.score || b.uses - a.uses).slice(0, limit);
}

// Everyday words for common category names, for notes with no history yet ("lunch 120" with a Meal category).
const WORDS: Record<string, string[]> = {
  meal: ['breakfast', 'lunch', 'dinner', 'brunch', 'supper', 'ข้าว', 'อาหาร'],
  'food & beverage': ['food', 'breakfast', 'lunch', 'dinner', 'snack', 'snacks', 'ข้าว', 'อาหาร', 'ขนม'],
  café: ['coffee', 'latte', 'cafe', 'tea', 'กาแฟ', 'ชา'],
  coffee: ['coffee', 'latte', 'cafe', 'กาแฟ'],
  transportation: ['taxi', 'bts', 'mrt', 'bus', 'train', 'metro', 'fuel', 'petrol', 'gas', 'parking', 'toll', 'แท็กซี่', 'รถไฟฟ้า', 'น้ำมัน'],
  groceries: ['grocery', 'supermarket', 'market', 'ตลาด'],
  pharmacy: ['medicine', 'drug', 'drugs', 'ยา'],
  salary: ['pay', 'paycheck', 'payday', 'เงินเดือน'],
};

/**
 * Category names a note points at when its history has nothing: a typed word that starts a word of the name
 * ("book" → Books, "transport" → Transportation), or an everyday word for it ("lunch" → Meal). Best first.
 */
export function nameMatches(note: string, names: string[]): string[] {
  const q = normNote(note).split(' ').filter(w => w.length >= 3 || /[฀-๿]/.test(w));
  if (!q.length) return [];
  const scored: [string, number][] = [];
  for (const name of names) {
    const n = normNote(name), words = n.split(' ');
    let score = 0;
    if (q.some(w => words.some(x => x.startsWith(w)))) score = 2;
    else if ((WORDS[name.toLowerCase()] || []).some(s => q.includes(s))) score = 1;
    if (score) scored.push([name, score]);
  }
  return scored.sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

// ---- note suggestions -----------------------------------------------------------------------

/** A past entry, for suggesting notes: the note as written, its category key, amount (minor units, positive) and currency. */
export interface PastEntry { note: string; key: string; amount: number; cur: string; date: string; card?: string }
/** A note you've written before, with the category, amount and date of its latest use and how often you used it. */
export interface NoteSuggestion { note: string; key: string; amount: number; cur: string; last: string; uses: number; card?: string }

/** Lowercase with single spaces, keeping numbers ("Dune 3", "7-11"): what two notes must share to be the same note. */
const fold = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Notes you've written before that fit what's typed, best first: all the ones that start with it, then ones where
 * every typed word starts a word ("pro" → "Claude Pro"); within each, each use counts, weighted down as it ages
 * (half after a year).
 * With nothing typed: notes you've used at least twice in the last 90 days, the recent ones first.
 * Each suggestion carries its latest use, so picking it can fill in that amount and category.
 */
export function noteSuggestions(history: readonly PastEntry[], typed: string, today: string, limit = 5): NoteSuggestion[] {
  const q = fold(typed), qw = q.split(' ');
  const groups = new Map<string, { s: NoteSuggestion; score: number; tier: number }>();
  for (const p of history) {
    const n = fold(p.note);
    if (!n) continue;
    const age = ageDays(p.date, today);
    let w: number, tier = 0;
    if (!q) {
      if (age > 90) continue;
      w = 0.5 ** (age / 30);
    } else {
      const words = n.split(' ');
      tier = n.startsWith(q) ? 2 : qw.every(x => words.some(y => y.startsWith(x))) ? 1 : 0;
      if (!tier) continue;
      w = 0.5 ** (age / 365);
    }
    const g = groups.get(n);
    if (!g) { groups.set(n, { s: { note: p.note.trim(), key: p.key, amount: p.amount, cur: p.cur, last: p.date, uses: 1, card: p.card || '' }, score: w, tier }); continue; }
    g.score += w;
    g.s.uses++;
    if (p.date > g.s.last) Object.assign(g.s, { note: p.note.trim(), key: p.key, amount: p.amount, cur: p.cur, last: p.date, card: p.card || '' });
  }
  return [...groups.values()].filter(g => q || g.s.uses >= 2)
    .sort((a, b) => b.tier - a.tier || b.score - a.score || b.s.uses - a.s.uses || (a.s.last < b.s.last ? 1 : -1)).slice(0, limit).map(g => g.s);
}
