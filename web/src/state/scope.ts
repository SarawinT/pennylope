// The account every page is scoped to ('' = all accounts), and the currency shown.
import { data, idsFor, inAcc } from '../data/derived.ts';
import { ui } from './ui.ts';

/** The scoped account id, remembered across restarts. */
export function scope(): string {
  const id = ui.scope ?? localStorage.getItem('scope') ?? '';
  return data().acc.has(id) ? (ui.scope = id) : ''; // keep the saved choice until accounts have loaded
}

export function setScope(id: string) {
  ui.scope = id || '';
  if (ui.scope) localStorage.setItem('scope', ui.scope); else localStorage.removeItem('scope');
  if (ui.scope) ui.catAccount = ui.scope;
  // keep the category filter only if this account has it
  if (ui.scope && ui.tx.category && !data().categories.some(c => inAcc(c, ui.scope!) && idsFor(ui.tx.category, ui.tx.exactCat).has(c.id))) ui.tx.category = '';
  ui.tx.limit = 200;
}

/** The scoped account's currency, or the one chosen for all accounts. */
export function currency(): string {
  const sc = scope();
  if (sc) return data().acc.get(sc)!.currency;
  const cs = data().currencies;
  if (!ui.currency || !cs.includes(ui.currency)) ui.currency = cs[0] || 'THB';
  return ui.currency;
}
