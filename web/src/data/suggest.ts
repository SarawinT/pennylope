// Category suggestions for the transaction sheet, from this device's copy of your history.
import { today } from '../lib/dates.ts';
import { nameMatches, normNote, suggest, type Past } from '../lib/suggest.ts';
import type { Category, CategoryType } from '../types.ts';
import * as db from './db.ts';
import { data, inAcc } from './derived.ts';

let memoV = -1;
let hist: Record<CategoryType, Past[]> = { expense: [], income: [] };

/** Past transactions by category type, keyed by category name so history in one account helps the others. */
function history(type: CategoryType) {
  if (memoV !== db.getVersion()) {
    memoV = db.getVersion();
    hist = { expense: [], income: [] };
    const { txs, cat, ckey } = data();
    for (const t of txs) {
      const c = t.transfer_id ? undefined : cat.get(t.category_id);
      if (c) hist[c.type].push({ note: normNote(t.note || ''), key: ckey(c.id), date: t.date });
    }
  }
  return hist[type];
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
