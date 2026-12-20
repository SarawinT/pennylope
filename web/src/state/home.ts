// Overview's layout: which sections show, in what order, and which half-width cards are made wide.
// Kept as a synced setting ("home_layout"), so every device shows the same Overview.
import * as db from '../data/db.ts';

export interface Section { id: string; name: string; em: string; about: string; on: boolean; wide: boolean; canWide: boolean }

/** Every section Overview can show, in the default order. Those off by default are the ones to add. */
export const SECTIONS: readonly Omit<Section, 'wide'>[] = [
  { id: 'quick', name: 'Quick add', em: '✍️', about: 'Type "lunch 120" to log it (/ jumps there on a computer)', on: true, canWide: false },
  { id: 'briefing', name: "Penny's briefing", em: '🐧', about: 'Budgets, unusual spending, payday', on: true, canWide: false },
  { id: 'stats', name: 'Balance and totals', em: '💰', about: "The account's balance, income, expense and net", on: true, canWide: false },
  { id: 'networth', name: 'Net worth', em: '🌐', about: 'Every account added up in your main currency', on: true, canWide: false },
  { id: 'chart', name: 'Income vs expense chart', em: '📈', about: 'Per day of the month (invested over time for stocks)', on: true, canWide: false },
  { id: 'spending', name: 'Spending by group', em: '🧾', about: "The month's biggest groups (holdings for stocks)", on: true, canWide: true },
  { id: 'cards', name: 'Credit cards', em: '💳', about: "This statement, the last one and when it's due, the limit used", on: true, canWide: true },
  { id: 'accounts', name: 'Accounts', em: '🏦', about: 'Each account and its balance', on: true, canWide: true },
  { id: 'budgets', name: 'Budgets', em: '🎯', about: "This month's budgets", on: true, canWide: true },
  { id: 'goals', name: 'Goals', em: '🚩', about: 'Savings goals and how close they are', on: true, canWide: true },
  { id: 'recent', name: 'Recent transactions', em: '🕒', about: 'The latest six', on: true, canWide: false },
  { id: 'week', name: 'This week', em: '📅', about: 'Spent so far this week, against the whole week before', on: false, canWide: true },
  { id: 'largest', name: 'Largest expenses', em: '🧾', about: "The month's five biggest", on: false, canWide: true },
];

type Saved = { id: string; on: boolean; wide?: boolean }[];

/** The layout as saved, with any section added to the app since then placed after the one it follows by default. */
export function homeLayout(): Section[] {
  let saved: Saved = [];
  try { saved = JSON.parse(db.get('settings', 'home_layout')?.value || '[]'); } catch { /* the default */ }
  const byId = new Map(SECTIONS.map(s => [s.id, s]));
  const out: Section[] = [];
  for (const s of saved) { const d = byId.get(s.id); if (d) { out.push({ ...d, on: !!s.on, wide: !!s.wide && d.canWide }); byId.delete(s.id); } }
  for (const d of byId.values()) {
    const i = SECTIONS.indexOf(d), before = SECTIONS.slice(0, i).reverse().find(x => out.some(o => o.id === x.id));
    out.splice(before ? out.findIndex(o => o.id === before.id) + 1 : 0, 0, { ...d, wide: false });
  }
  return out;
}

export const saveHomeLayout = (l: Pick<Section, 'id' | 'on' | 'wide'>[]) =>
  db.put('settings', 'home_layout', { value: JSON.stringify(l.map(s => ({ id: s.id, on: s.on, ...(s.wide ? { wide: true } : {}) }))) });
export const resetHomeLayout = () => db.put('settings', 'home_layout', { value: '[]' });
