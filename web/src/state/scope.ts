// The account every page is scoped to, and the currency shown. There is no "all accounts" view:
// each account is its own world (a stock account's portfolio doesn't add up with daily spending).
import { data, idsFor, inAcc } from '../data/derived.ts';
import { ui } from './ui.ts';

/** The scoped account id, remembered across restarts: the last one picked, else the first open account.
 * '' only while there are no accounts (none yet, or not loaded). */
export function scope(): string {
  const { acc, accounts } = data();
  const id = ui.scope || localStorage.getItem('scope') || '';
  if (acc.has(id)) return (ui.scope = id);
  if (!accounts.length) return ''; // keep the saved choice until accounts have loaded
  return (ui.scope = (accounts.find(a => !a.archived) || accounts[0]).id);
}

export function setScope(id: string) {
  if (!data().acc.has(id)) return;
  ui.scope = id;
  if (ui.scope) localStorage.setItem('scope', ui.scope); else localStorage.removeItem('scope');
  if (ui.scope) ui.catAccount = ui.scope;
  // keep the category filter only if this account has it
  if (ui.scope && ui.tx.category && !data().categories.some(c => inAcc(c, ui.scope!) && idsFor(ui.tx.category, ui.tx.exactCat).has(c.id))) ui.tx.category = '';
  ui.tx.limit = 200;
  ui.tx.symbol = ''; // a symbol belongs to one stock account
}

/** The scoped account's currency (or a fallback while there are no accounts). */
export function currency(): string {
  const sc = scope();
  if (sc) return data().acc.get(sc)!.currency;
  const cs = data().currencies;
  if (!ui.currency || !cs.includes(ui.currency)) ui.currency = cs[0] || 'THB';
  return ui.currency;
}
