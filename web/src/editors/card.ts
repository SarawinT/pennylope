// Add or edit a credit card: which account it's used from, when its statement closes and is due, its limit.
import { onClick } from '../app/actions.ts';
import { calcInput } from '../components/calc-input.ts';
import { closeBtn, fields, openSheet } from '../components/sheet.ts';
import { toast } from '../components/toast.ts';
import * as db from '../data/db.ts';
import { data } from '../data/derived.ts';
import { parseAmount } from '../lib/calc.ts';
import { startPaidUntil } from '../lib/cards.ts';
import { today } from '../lib/dates.ts';
import { $, $$, esc, safeColor } from '../lib/dom.ts';
import { strip, type Change } from '../types.ts';
import { GOAL_COLORS } from './goal.ts';

interface CardForm { name: HTMLInputElement; account: HTMLSelectElement; close: HTMLInputElement; due: HTMLInputElement; limit: HTMLInputElement; archived: HTMLInputElement }

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
export const dayName = (n: number) => (n >= 31 ? 'last day' : ordinal(n));

export function cardEditor(id?: string) {
  const k = id ? db.get('cards', id) : null, { accounts, txs } = data();
  const usable = accounts.filter(a => a.type !== 'stock' && (!a.archived || a.id === k?.account_id));
  const used = k ? txs.filter(t => t.card_id === k.id).length : 0;
  let color = k?.color || GOAL_COLORS[(data().cards.length + 1) % GOAL_COLORS.length];
  const cur = (accId: string) => data().acc.get(accId)?.currency || 'THB';
  openSheet(`<div class="sheet-head"><h3>${k ? 'Edit credit card' : 'New credit card'}</h3>${closeBtn}</div>
    <p class="muted small sheet-sub" style="margin-top:0">Mark a transaction <b>Paid with</b> this card when you add it. The money leaves the account right away, as now; the card adds up what you put on it each statement.</p>
    <label class="field">Name<input class="input" name="name" value="${esc(k?.name || '')}" placeholder="e.g. KTC Visa" required autocomplete="off"></label>
    <label class="field">Used from account<select class="input" name="account">${usable.map(a => `<option value="${esc(a.id)}" ${a.id === (k?.account_id || usable[0]?.id) ? 'selected' : ''}>${esc(a.name)} (${esc(a.currency)})</option>`).join('')}</select></label>
    <div class="two"><label class="field">Statement closes on day<input class="input num" name="close" type="number" min="1" max="31" inputmode="numeric" value="${k?.close_day || ''}" placeholder="e.g. 15" required></label>
      <label class="field">Payment due on day<input class="input num" name="due" type="number" min="1" max="31" inputmode="numeric" value="${k?.due_day || ''}" placeholder="e.g. 3" required></label></div>
    <p class="muted small" id="k-explain" style="margin:-4px 0 0"></p>
    <label class="field"><span>Credit limit (<span id="k-cur">${esc(cur(k?.account_id || usable[0]?.id || ''))}</span>, optional)</span><input class="input num" name="limit" inputmode="decimal" value="${k?.credit_limit ? k.credit_limit / 100 : ''}" placeholder="e.g. 50000" autocomplete="off"></label>
    <div class="field"><span class="muted small">Colour</span><div class="swatches" id="k-colors">${GOAL_COLORS.map(c => `<button type="button" class="swatch ${c === color ? 'on' : ''}" style="--sw:${c}" data-color="${c}" aria-label="Colour ${c}" aria-pressed="${c === color}"></button>`).join('')}</div></div>
    ${k ? `<label class="check"><input type="checkbox" name="archived" ${k.archived ? 'checked' : ''}> Archived <span class="muted small">(hidden from Paid with; its transactions keep the mark)</span></label>` : ''}
    <div class="actions">${k ? '<button class="btn danger left" value="delete" formnovalidate>Delete</button>' : ''}<button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></div>`,
    async (form, action) => {
      const f = fields<CardForm>(form);
      if (action === 'delete' && k) {
        if (used && !confirm(`Delete ${k.name}? Its ${used} transaction${used === 1 ? '' : 's'} stay, without the card mark.`)) return false;
        await db.putMany([{ table: 'cards', id: k.id, data: strip(k), deleted: true },
          ...data().txs.filter(t => t.card_id === k.id).map((t): Change => ({ table: 'transactions', id: t.id, data: { ...strip(t), card_id: '' } }))]);
        toast('Card deleted');
        return;
      }
      const name = f.name.value.trim(), close = +f.close.value, due = +f.due.value;
      if (!name) { toast('Name is required'); return false; }
      if (!f.account.value) { toast('Create an account first'); return false; }
      if (!(close >= 1 && close <= 31) || !(due >= 1 && due <= 31)) { toast('Days are 1 to 31'); return false; }
      const limit = f.limit.value.trim() ? parseAmount(f.limit.value) : 0;
      if (Number.isNaN(limit) || limit < 0) { toast('The limit should be a number'); return false; }
      const row = { name, account_id: f.account.value, color: safeColor(color), close_day: Math.round(close), due_day: Math.round(due), credit_limit: Math.round(limit * 100) };
      if (k) {
        // a new closing day moves the statements: keep what's paid on the old ones
        await db.put('cards', k.id, { ...strip(k), ...row, archived: f.archived.checked });
        toast('Saved');
        return;
      }
      await db.put('cards', db.uid(), { ...row, paid_until: startPaidUntil(row.close_day, row.due_day, today()), archived: false, sort: data().cards.length });
      toast(`${name} added. Mark transactions Paid with it when you add them.`);
    },
    form => {
      const f = fields<CardForm>(form);
      calcInput(f.limit);
      const explain = () => {
        const c = +f.close.value, d = +f.due.value;
        $('#k-explain', form).textContent = c >= 1 && c <= 31 && d >= 1 && d <= 31
          ? `Each statement runs to the ${dayName(c)} of the month; it's due on the ${dayName(d)}${d > c ? ' of the same month' : ' of the month after'}.` : '';
      };
      f.close.addEventListener('input', explain); f.due.addEventListener('input', explain); explain();
      f.account.addEventListener('change', () => { $('#k-cur', form).textContent = cur(f.account.value); });
      $('#k-colors', form).addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLButtonElement>('[data-color]');
        if (!b) return;
        color = safeColor(b.dataset.color);
        $$('#k-colors button', form).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
      });
      if (!k) f.name.focus();
    });
}

onClick('edit-card', el => cardEditor(el.dataset.id));
