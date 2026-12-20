// Move money between two accounts. A transfer is two transactions sharing a transfer_id: money out of
// one account and into the other. Balances change; income and expense don't. Across currencies each
// side has its own amount (what left, what arrived).
import { dateField } from '../components/date-field.ts';
import { calcInput } from '../components/calc-input.ts';
import { closeBtn, fields, openSheet } from '../components/sheet.ts';
import { toast } from '../components/toast.ts';
import * as db from '../data/db.ts';
import { data } from '../data/derived.ts';
import { parseAmount } from '../lib/calc.ts';
import { today } from '../lib/dates.ts';
import { $, $maybe, esc } from '../lib/dom.ts';
import { money } from '../lib/money.ts';
import { scene } from '../penny/penny.ts';
import { scope } from '../state/scope.ts';
import { strip, type Change, type Transaction } from '../types.ts';

interface TransferForm {
  amount: HTMLInputElement;
  received: HTMLInputElement;
  from: HTMLSelectElement;
  to: HTMLSelectElement;
  date: HTMLInputElement;
  note: HTMLInputElement;
}

/** Values carried over when switching from the transaction sheet, or from a goal's "Transfer in". */
export interface TransferPreset { amount?: string; date?: string; from?: string; to?: string; note?: string }

/** The type switch shared with the transaction sheet: Expense / Income / Transfer. */
export const typeSeg = (on: 'expense' | 'income' | 'transfer') => `<div class="seg seg-full" id="tx-type">${([['expense', '📤 Expense', 'exp'], ['income', '📥 Income', 'inc'], ['transfer', '🔁 Transfer', 'acc']] as const)
  .map(([k, l, c]) => `<button type="button" data-type="${k}" class="t-${c} ${on === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;

const fmtAmount = (minor: number) => (Math.abs(minor) / 100).toFixed(2).replace(/\.00$/, '');

/**
 * Edit the transfer with this id, or make a new one. switchTo opens the transaction sheet for a new
 * expense or income with what's typed so far (passed in to avoid an import cycle).
 */
export function transferEditor(transferId?: string, preset: TransferPreset = {}, switchTo?: (type: 'expense' | 'income', p: TransferPreset) => void) {
  const { accounts, acc, legs } = data();
  const pair = transferId ? legs.get(transferId) : undefined;
  if (transferId && (!pair || pair.length !== 2)) { toast('This transfer is incomplete; it may still be syncing'); return; }
  const [out, inn] = pair || [];
  const live = accounts.filter(a => !a.archived);
  const lastAcc = localStorage.getItem('lastAccount') || '';
  const fromId = out?.account_id || preset.from || scope() || (acc.has(lastAcc) ? lastAcc : live[0]?.id) || '';
  const toId = inn?.account_id || preset.to || live.find(a => a.id !== fromId)?.id || '';
  if (accounts.length < 2) { toast('Add a second account first (Categories & Accounts)'); return; }
  const opts = (sel: string) => accounts.filter(a => !a.archived || a.id === sel)
    .map(a => `<option value="${esc(a.id)}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)} (${esc(a.currency)})</option>`).join('');
  const cur = (id: string) => acc.get(id)?.currency || 'THB';

  openSheet(`
    <div class="sheet-head">${scene('transfer', 48)}<h3>${pair ? 'Edit transfer' : 'New transfer'}</h3>${closeBtn}</div>
    ${pair ? '' : typeSeg('transfer')}
    <div class="amount-wrap"><span class="cur" id="tf-cur">${esc(cur(fromId))}</span>
      <input class="amount-input num t-acc" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-label="Amount" value="${esc(out ? fmtAmount(out.amount) : preset.amount || '')}"></div>
    <div class="xfer-accts">
      <label class="field">From<select class="input" name="from">${opts(fromId)}</select></label>
      <button type="button" class="btn icon xfer-swap" id="tf-swap" aria-label="Swap accounts" title="Swap"><svg viewBox="0 0 24 24"><path d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3"/></svg></button>
      <label class="field">To<select class="input" name="to">${opts(toId)}</select></label>
    </div>
    <label class="field" id="tf-recv" hidden><span>Received in <b id="tf-to-cur"></b></span><input class="input" name="received" inputmode="decimal" autocomplete="off" placeholder="Amount that arrived" value="${esc(inn ? fmtAmount(inn.amount) : '')}"></label>
    <div class="two"><label class="field">Date${dateField(out?.date || preset.date || today(), 'name="date" required')}</label>
      <label class="field">Note<input class="input" name="note" value="${esc(out?.note ?? preset.note ?? '')}" placeholder="Optional"></label></div>
    <div class="penny-note" id="tf-hint" aria-live="polite" hidden></div>
    <div class="actions">${pair ? '<button class="btn danger left" value="delete" formnovalidate>Delete</button>' : ''}<button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></div>`,

    async (form, action) => {
      const f = fields<TransferForm>(form);
      if (action === 'delete' && pair) {
        await db.putMany(pair.map((t): Change => ({ table: 'transactions', id: t.id, data: strip(t), deleted: true })));
        toast('Transfer deleted', { label: 'Undo', run: () => db.putMany(pair.map((t): Change => ({ table: 'transactions', id: t.id, data: strip(t) }))) });
        return;
      }
      const amt = parseAmount(f.amount.value);
      if (!(amt > 0)) { toast('Enter an amount'); f.amount.focus(); return false; }
      if (!f.from.value || !f.to.value) { toast('Pick both accounts'); return false; }
      if (f.from.value === f.to.value) { toast('Pick two different accounts'); return false; }
      const sameCur = cur(f.from.value) === cur(f.to.value);
      const recv = sameCur ? amt : parseAmount(f.received.value);
      if (!(recv > 0)) { toast(`Enter how much arrived in ${cur(f.to.value)}`); f.received.focus(); return false; }
      const tid = transferId || db.uid(), date = f.date.value || today(), note = f.note.value.trim(), now = Date.now();
      const leg = (t: Transaction | undefined, account_id: string, amount: number): Change => ({
        table: 'transactions', id: t?.id || db.uid(),
        data: { date, amount, account_id, category_id: '', note, exclude_report: true, created_at: t?.created_at || now, transfer_id: tid },
      });
      const items = [leg(out, f.from.value, -Math.round(amt * 100)), leg(inn, f.to.value, Math.round(recv * 100))];
      localStorage.setItem('lastAccount', f.from.value);
      await db.putMany(items);
      if (pair) { toast('Saved'); return; }
      const fromA = acc.get(f.from.value)!, toA = acc.get(f.to.value)!;
      toast(`Moved ${money(Math.round(amt * 100), fromA.currency)} from ${fromA.name} to ${toA.name}${sameCur ? '' : ` (${money(Math.round(recv * 100), toA.currency)} arrived)`}.`,
        { label: 'Undo', run: () => db.putMany(items.map(c => ({ ...c, deleted: true }))) }, 'noted');
    },

    form => {
      const f = fields<TransferForm>(form);
      const recvRow = $('#tf-recv', form), hint = $('#tf-hint', form);
      const refresh = () => {
        const a = cur(f.from.value), b = cur(f.to.value);
        $('#tf-cur', form).textContent = a;
        $('#tf-to-cur', form).textContent = b;
        recvRow.hidden = a === b;
        // across currencies: the rate the two amounts imply
        const x = parseAmount(f.amount.value), y = parseAmount(f.received.value);
        if (a !== b && x > 0 && y > 0) {
          hint.textContent = y >= x ? `Rate: 1 ${a} = ${(y / x).toFixed(4)} ${b}` : `Rate: 1 ${b} = ${(x / y).toFixed(4)} ${a}`;
          hint.hidden = false;
        } else if (f.from.value === f.to.value) {
          hint.textContent = 'Pick two different accounts.';
          hint.hidden = false;
        } else hint.hidden = true;
      };
      $('#tf-swap', form).addEventListener('click', () => {
        const a = f.from.value;
        f.from.value = f.to.value;
        f.to.value = a;
        f.from.dispatchEvent(new Event('change', { bubbles: true })); // the app-styled dropdowns follow
        f.to.dispatchEvent(new Event('change', { bubbles: true }));
      });
      for (const el of [f.from, f.to]) el.addEventListener('change', refresh);
      for (const el of [f.amount, f.received]) el.addEventListener('input', refresh);
      calcInput(f.amount);
      calcInput(f.received);
      $maybe('#tx-type', form)?.addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLButtonElement>('button');
        const type = b?.dataset.type;
        if (type !== 'expense' && type !== 'income' || !switchTo) return;
        switchTo(type, { amount: f.amount.value, date: f.date.value, from: f.from.value, note: f.note.value });
      });
      refresh();
      if (!pair && (matchMedia('(min-width: 900px)').matches || matchMedia('(pointer: coarse)').matches)) f.amount.focus();
    });
}
