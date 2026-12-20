// Category and note suggestions for the transaction sheet, from this device's copy of your history.
import { today } from '../lib/dates.ts';
import { nameMatches, normNote, noteSuggestions, suggest, type Past, type PastEntry } from '../lib/suggest.ts';
import type { Category, CategoryType } from '../types.ts';
import * as db from './db.ts';
import { data, inAcc } from './derived.ts';
import { cardsOf } from './cards.ts';

let memoV = -1;
let hist: Record<CategoryType, Past[]> = { expense: [], income: [] };
let notes: Record<CategoryType, PastEntry[]> = { expense: [], income: [] };

/** Past transactions by category type, keyed by category name so history in one account helps the others. */
function history(type: CategoryType) {
  load();
  return hist[type];
}

function load() {
  if (memoV !== db.getVersion()) {
    memoV = db.getVersion();
    hist = { expense: [], income: [] };
    notes = { expense: [], income: [] };
    const { txs, cat, ckey, acc } = data();
    for (const t of txs) {
      const c = t.transfer_id ? undefined : cat.get(t.category_id);
      if (!c) continue;
      hist[c.type].push({ note: normNote(t.note || ''), key: ckey(c.id), date: t.date });
      if (t.note?.trim()) notes[c.type].push({ note: t.note, key: ckey(c.id), amount: Math.abs(t.amount), cur: acc.get(t.account_id)?.currency || '', date: t.date, card: t.card_id || '' });
    }
  }
}

export interface CatSuggestion { c: Category; uses: number }

/**
 * Up to `limit` categories of this type in this account, best first: the ones you used for similar notes, or,
 * with no note yet, the ones you used most in recent weeks. A note with no history falls back to category names.
 * `fromNote` says which.
 */
export function catSuggestions(note: string, type: CategoryType, accountId: string, limit = 3) {
  const { categories, ckey } = data();
  const fromNote = normNote(note).length >= 2;
  const list: CatSuggestion[] = [];
  for (const s of suggest(history(type), note, today(), limit + 3)) {
    const c = categories.find(c => c.type === type && inAcc(c, accountId) && ckey(c.id) === s.key);
    if (c && !list.some(x => x.c.id === c.id)) list.push({ c, uses: s.uses });
    if (list.length === limit) break;
  }
  // nothing in your history for this note: categories whose names it points at ("books", "lunch" → Meal)
  if (fromNote && !list.length) {
    const { usage } = data(); // ties go to the category you use most
    const own = categories.filter(c => c.type === type && inAcc(c, accountId)).sort((a, b) => (usage.get(b.id) || 0) - (usage.get(a.id) || 0));
    for (const name of nameMatches(note, own.map(c => c.name)).slice(0, limit)) list.push({ c: own.find(c => c.name === name)!, uses: 0 });
  }
  return { fromNote, list };
}

export interface NoteSugg { note: string; amount: number; cur: string; uses: number; last: string; c?: Category; /** The card it was paid with last time, if that card is used from this account. */ card: string }

/** Notes you've written before for this type that fit what's typed, each with its latest amount and its category in this account (if it has one). */
export function noteSuggestionsFor(typed: string, type: CategoryType, accountId: string, limit = 5): NoteSugg[] {
  load();
  const { categories, ckey } = data();
  return noteSuggestions(notes[type], typed, today(), limit).map(s => ({
    note: s.note, amount: s.amount, cur: s.cur, uses: s.uses, last: s.last,
    c: categories.find(c => c.type === type && inAcc(c, accountId) && ckey(c.id) === s.key),
    card: cardsOf(accountId).some(k => k.id === s.card) ? s.card! : '',
  }));
}

/** The card a note was paid with the last time you wrote it in this account ('' for none): Quick add's default. */
export function cardForNote(note: string, type: CategoryType, accountId: string) {
  const want = normNote(note);
  if (!want) return '';
  return noteSuggestionsFor(note, type, accountId, 20).find(s => normNote(s.note) === want)?.card || '';
}
