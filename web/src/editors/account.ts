// Add or edit an account. A new account can copy another account's categories and start with a balance;
// an existing one can be set to its real balance, which adds an "Adjust Balance" transaction left out of reports.
import { onClick } from '../app/actions.ts';
import { calcInput } from '../components/calc-input.ts';
import { closeBtn, fields, openSheet } from '../components/sheet.ts';
import { toast } from '../components/toast.ts';
import * as db from '../data/db.ts';
import { data } from '../data/derived.ts';
import { parseAmount } from '../lib/calc.ts';
import { today } from '../lib/dates.ts';
import { esc } from '../lib/dom.ts';
import { money } from '../lib/money.ts';
import { ACCOUNT_TYPES, strip, type AccountType, type Change } from '../types.ts';
import { scene } from '../penny/penny.ts';

interface AccountForm {
  name: HTMLInputElement;
  currency: HTMLInputElement;
  type: HTMLSelectElement;
  /** Editing only. */
  archived: HTMLInputElement;
  /** Editing only: the real balance now. */
  balance: HTMLInputElement;
  /** New accounts only. */
  opening: HTMLInputElement;
  copy: HTMLSelectElement;
}

export function accountEditor(id?: string) {
  const a = id ? db.get('accounts', id) : null, used = !!a && data().txs.some(t => t.account_id === a.id);
  const bal = a ? data().balance.get(a.id) || 0 : 0;
  openSheet(`<div class="sheet-head">${scene('account', 48)}<h3>${a ? 'Edit account' : 'New account'}</h3>${closeBtn}</div>
    <label class="field">Name<input class="input" name="name" value="${esc(a?.name || '')}" required></label>
    <label class="field">Type<select class="input" name="type">${ACCOUNT_TYPES.map(([k, l]) => `<option value="${k}" ${(a?.type || 'saving') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="two"><label class="field">Currency<input class="input" name="currency" value="${esc(a?.currency || 'THB')}" maxlength="3" style="text-transform:uppercase"></label>
    ${a ? `<label class="check" style="align-self:end;padding-bottom:10px"><input type="checkbox" name="archived" ${a.archived ? 'checked' : ''}> Archived</label>` : `<label class="field">Opening balance<input class="input" name="opening" inputmode="decimal" placeholder="0"></label>`}</div>
    ${a ? `<label class="field">Balance<input class="input" name="balance" inputmode="decimal" value="${bal / 100}"></label>
    <p class="muted small" style="margin:-4px 0 10px">Change it to what the account really holds; the difference is added as an <i>Adjust Balance</i> transaction left out of reports.</p>` : ''}
    ${a ? '' : `<label class="field">Categories<select class="input" name="copy"><option value="">Start with no categories</option>${data().accounts.map((x, i) => `<option value="${esc(x.id)}" ${i === 0 ? 'selected' : ''}>Copy from ${esc(x.name)} (${data().categories.filter(c => c.account_id === x.id).length})</option>`).join('')}</select></label>`}
    <div class="actions">${a && !used ? '<button class="btn danger left" value="delete" formnovalidate>Delete</button>' : ''}<button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></div>`,

    async (form, action) => {
      const f = fields<AccountForm>(form);
      if (action === 'delete' && a) {
        // its categories and their budgets go with it, and its goals with their entries
        const cats = data().categories.filter(c => c.account_id === a.id), ids = new Set(cats.map(c => c.id));
        const goals = data().goals.filter(g => g.account_id === a.id);
        await db.putMany([{ table: 'accounts', id: a.id, data: strip(a), deleted: true },
          ...cats.map((c): Change => ({ table: 'categories', id: c.id, data: strip(c), deleted: true })),
          ...data().budgets.filter(b => ids.has(b.category_id)).map((b): Change => ({ table: 'budgets', id: b.id, data: strip(b), deleted: true })),
          ...goals.map((g): Change => ({ table: 'goals', id: g.id, data: strip(g), deleted: true })),
          ...goals.flatMap(g => data().goalEntries.get(g.id) || []).map((e): Change => ({ table: 'goal_entries', id: e.id, data: strip(e), deleted: true }))]);
        return;
      }
      const name = f.name.value.trim();
      if (!name) { toast('Name is required'); return false; }
      const cur = (f.currency.value.trim() || 'THB').toUpperCase(), type = f.type.value as AccountType;
      if (a) {
        const target = parseAmount(f.balance.value);
        if (isNaN(target)) { toast('Balance isn\'t a number'); return false; }
        const items: Change[] = [{ table: 'accounts', id: a.id, data: { ...strip(a), name, currency: cur, type, archived: f.archived.checked } }];
        // only when the field was changed, against the balance as it is now (a sync may have moved it)
        const diff = f.balance.value.trim() === String(bal / 100) ? 0 : Math.round(target * 100) - (data().balance.get(a.id) || 0);
        if (diff) items.push(...adjustment(a.id, diff));
        await db.putMany(items);
        if (diff) toast(`Balance adjusted by ${money(diff, cur, { sign: true })}`);
        return;
      }

      const nid = db.uid(), items: Change[] = [{ table: 'accounts', id: nid, data: { name, currency: cur, type, archived: false, sort: data().accounts.length } }];
      const newIds = new Map<string, string>(), src = data().categories.filter(c => f.copy.value && c.account_id === f.copy.value);
      for (const c of src) newIds.set(c.id, db.uid());
      for (const c of src) items.push({ table: 'categories', id: newIds.get(c.id)!, data: { ...strip(c), account_id: nid, parent_id: newIds.get(c.parent_id || '') || '' } });
      const opening = parseAmount(f.opening.value);
      if (opening > 0) {
        // the opening balance is an "Other Income" transaction
        const copied = src.find(c => c.name.toLowerCase() === 'other income');
        let catId = copied ? newIds.get(copied.id)! : '';
        if (!catId) {
          catId = db.uid();
          items.push({ table: 'categories', id: catId, data: { name: 'Other Income', type: 'income', icon: '💰', color: '#27ae60', parent_id: '', account_id: nid } });
        }
        items.push({ table: 'transactions', id: db.uid(), data: { date: today(), amount: Math.round(opening * 100), account_id: nid, category_id: catId, note: 'Initial Balance', exclude_report: false, created_at: Date.now() } });
      }
      await db.putMany(items);
    },
    form => { const f = fields<AccountForm>(form); if (f.opening) calcInput(f.opening); if (f.balance) calcInput(f.balance); });
}

/** The changes that move an account's balance by diff (minor units): one transaction, excluded from reports,
 *  in the account's Other Income or Other Expense category (made if missing), as Money Lover's Adjust Balance does. */
function adjustment(accountId: string, diff: number): Change[] {
  const up = diff > 0, name = up ? 'Other Income' : 'Other Expense', out: Change[] = [];
  let catId = data().categories.find(c => c.account_id === accountId && c.name.toLowerCase() === name.toLowerCase())?.id;
  if (!catId) {
    catId = db.uid();
    out.push({ table: 'categories', id: catId, data: up
      ? { name, type: 'income', icon: '💰', color: '#27ae60', parent_id: '', account_id: accountId }
      : { name, type: 'expense', icon: '📦', color: '#7f8c8d', parent_id: '', account_id: accountId } });
  }
  out.push({ table: 'transactions', id: db.uid(), data: { date: today(), amount: diff, account_id: accountId, category_id: catId, note: 'Adjust Balance', exclude_report: true, created_at: Date.now() } });
  return out;
}

onClick('edit-account', el => accountEditor(el.dataset.id));
