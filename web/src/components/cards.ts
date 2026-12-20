// A credit card at a glance: the last statement (its amount, due date, and Mark paid), this cycle so far, the
// limit in use and the last six statements. Shown on Categories & Accounts and on Overview.
import { onClick } from '../app/actions.ts';
import { beforeStatement, setPaidUntil, statusOf } from '../data/cards.ts';
import { data } from '../data/derived.ts';
import { esc, safeColor } from '../lib/dom.ts';
import { money } from '../lib/money.ts';
import { showTxRange } from '../state/ui.ts';
import type { Card } from '../types.ts';

const md = (d: string) => d.slice(5); // "12-15": the year is clear from the range
const range = (from: string, to: string) => `${from} – ${md(to)}`;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dueText(days: number) {
  if (days > 1) return `in ${days} days`;
  if (days === 1) return 'tomorrow';
  if (days === 0) return 'today';
  return `${-days} day${days === -1 ? '' : 's'} late`;
}

/** One card's block. `edit` adds the Edit button (Categories & Accounts). */
export function cardBlock(k: Card, edit = false) {
  const s = statusOf(k), cur = data().acc.get(k.account_id)?.currency || 'THB', L = s.last, C = s.current;
  const late = s.unpaid && s.toDue < 0, soon = s.unpaid && s.toDue >= 0 && s.toDue <= 5;
  const lastState = L.total <= 0 ? '<span class="muted small">Nothing to pay</span>'
    : L.paid ? `<span class="cc-paid">✓ Paid</span><button type="button" class="link small" data-action="card-unpaid" data-id="${esc(k.id)}">Undo</button>`
    : `<span class="cc-due ${late ? 'late' : soon ? 'soon' : ''}">Due ${esc(L.due)} · ${dueText(s.toDue)}</span><button type="button" class="btn small primary" data-action="card-paid" data-id="${esc(k.id)}">Mark paid</button>`;
  const max = Math.max(1, ...s.closed.map(x => x.total), C.total);
  const hist = [...s.closed].reverse().concat(C).map((x, i, all) => {
    const now = i === all.length - 1, h = Math.max(4, Math.round((Math.max(0, x.total) / max) * 100));
    return `<button type="button" class="cc-bar ${now ? 'now' : ''} ${x.paid ? 'paid' : ''}" style="--h:${h}%" data-action="card-txs" data-id="${esc(k.id)}" data-from="${x.from}" data-to="${x.to}"
      title="${esc(`${range(x.from, x.to)}: ${money(x.total, cur)}${now ? ' so far' : x.paid ? ', paid' : ''}`)}" aria-label="${esc(`${range(x.from, x.to)}: ${money(x.total, cur)}`)}"><i></i><span>${MON[+x.to.slice(5, 7) - 1]}</span></button>`;
  }).join('');
  const used = s.used === null ? '' : `<div class="cc-limit"><div class="cc-limit-bar ${s.used >= 0.9 ? 'hot' : s.used >= 0.7 ? 'warm' : ''}"><i style="width:${Math.min(100, s.used * 100).toFixed(1)}%"></i></div>
    <span class="muted small">${money(Math.max(0, s.owed), cur)} of ${money(k.credit_limit, cur, { noCents: true })} limit used · ${Math.round(s.used * 100)}%</span></div>`;
  return `<div class="cc ${k.archived ? 'archived' : ''}" style="--cc:${safeColor(k.color)}">
    <div class="cc-head"><span class="cc-ico" aria-hidden="true">💳</span><b class="grow">${esc(k.name)}${k.archived ? ' <span class="badge">archived</span>' : ''}</b>
      <span class="muted small">${esc(data().acc.get(k.account_id)?.name || '')}</span>${edit ? `<button type="button" class="btn small" data-action="edit-card" data-id="${esc(k.id)}">Edit</button>` : ''}</div>
    <div class="cc-grid">
      <div class="cc-cell"><span class="muted small">Last statement · ${esc(range(L.from, L.to))}</span>
        <button type="button" class="cc-amt num" data-action="card-txs" data-id="${esc(k.id)}" data-from="${L.from}" data-to="${L.to}" title="See its transactions">${money(L.total, cur)}</button>
        <div class="cc-state">${lastState}</div></div>
      <div class="cc-cell"><span class="muted small">This cycle · since ${esc(C.from)}</span>
        <button type="button" class="cc-amt num" data-action="card-txs" data-id="${esc(k.id)}" data-from="${C.from}" data-to="${C.to}" title="See its transactions">${money(C.total, cur)}</button>
        <span class="muted small">${C.n} transaction${C.n === 1 ? '' : 's'} · closes ${esc(C.to)}</span></div>
    </div>
    ${used}
    <div class="cc-hist" aria-label="Last statements">${hist}</div>
  </div>`;
}

const cardOf = (el: HTMLElement) => data().card.get(el.dataset.id || '');
onClick('card-paid', el => { const k = cardOf(el); if (k) void setPaidUntil(k, statusOf(k).last.to, `${k.name}: statement marked paid`); });
onClick('card-unpaid', el => { const k = cardOf(el); if (k) void setPaidUntil(k, beforeStatement(statusOf(k).last.from), `${k.name}: statement marked unpaid`); });
onClick('card-txs', el => { const k = cardOf(el); if (k) showTxRange(el.dataset.from!, el.dataset.to!, { card: k.id }); });
