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
