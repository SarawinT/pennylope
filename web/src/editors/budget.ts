// Add or edit a monthly budget for an expense category (a group's budget counts its sub-categories).
import { onClick } from '../app/actions.ts';
import { calcInput } from '../components/calc-input.ts';
import { closeBtn, fields, openSheet } from '../components/sheet.ts';
import { toast } from '../components/toast.ts';
import * as db from '../data/db.ts';
import { data } from '../data/derived.ts';
import { parseAmount } from '../lib/calc.ts';
import { $, esc } from '../lib/dom.ts';
import { currency } from '../state/scope.ts';
import { scene } from '../penny/penny.ts';

interface BudgetForm { cat: HTMLSelectElement; amount: HTMLInputElement }

export function budgetEditor(id?: string) {
  const b = id ? db.get('budgets', id) : null, { categories, budgets, accounts, acc, cat } = data();
  // categories without a budget yet, per account
  const free = categories.filter(c => c.type === 'expense' && (c.id === b?.category_id || !budgets.some(x => x.category_id === c.id)));
  const curOfCat = (cid: string | undefined) => acc.get(cat.get(cid || '')?.account_id || '')?.currency || currency();
  const opts = accounts.map(a => {
    const cs = free.filter(c => c.account_id === a.id);
    return cs.length ? `<optgroup label="${esc(a.name)}">${cs.map(c => `<option value="${esc(c.id)}" ${c.id === b?.category_id ? 'selected' : ''}>${esc(c.icon + ' ' + c.name)}</option>`).join('')}</optgroup>` : '';
  }).join('');
  openSheet(`<div class="sheet-head">${scene('budget', 48)}<h3>${b ? 'Edit budget' : 'New budget'}</h3>${closeBtn}</div>
    <label class="field">Category<select class="input" name="cat" ${b ? 'disabled' : ''}>${opts}</select></label>
    <label class="field"><span>Monthly limit (<span id="b-cur">${esc(curOfCat(b?.category_id || free.find(c => acc.has(c.account_id || ''))?.id))}</span>)</span><input class="input" name="amount" inputmode="decimal" value="${b ? b.amount / 100 : ''}" required></label>
    <div class="actions">${b ? '<button class="btn danger left" value="delete" formnovalidate>Delete</button>' : ''}<button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></div>`,
    async (form, action) => {
      const f = fields<BudgetForm>(form);
      if (action === 'delete' && b) { await db.remove('budgets', b.id); return; }
      const amt = parseAmount(f.amount.value);
      if (!(amt > 0)) { toast('Enter an amount'); return false; }
      await db.put('budgets', b?.id || db.uid(), { category_id: b?.category_id || f.cat.value, amount: Math.round(amt * 100) });
    },
    form => {
      const f = fields<BudgetForm>(form);
      calcInput(f.amount);
      f.cat.addEventListener('change', () => { $('#b-cur', form).textContent = curOfCat(f.cat.value); });
    });
}

onClick('new-budget', () => budgetEditor());
onClick('edit-budget', el => budgetEditor(el.dataset.id));
