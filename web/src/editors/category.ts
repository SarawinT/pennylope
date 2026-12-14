// Add or edit a category: its group, or merge it into another one.
import { onClick } from '../app/actions.ts';
import { catOptions } from '../components/fragments.ts';
import { closeBtn, fields, openSheet } from '../components/sheet.ts';
import { toast } from '../components/toast.ts';
import * as db from '../data/db.ts';
import { data, inAcc } from '../data/derived.ts';
import { esc, safeColor } from '../lib/dom.ts';
import { ui } from '../state/ui.ts';
import { strip, type CategoryType, type Change } from '../types.ts';
import { scene } from '../penny/penny.ts';

interface CategoryForm {
  icon: HTMLInputElement;
  color: HTMLInputElement;
  name: HTMLInputElement;
  type: HTMLSelectElement;
  /** Missing for a group with sub-categories… */
  parent?: HTMLSelectElement;
  /** …and for categories with no transactions. */
  merge?: HTMLSelectElement;
}

export function categoryEditor(id?: string) {
  const c = id ? db.get('categories', id) : null, n = c ? (data().usage.get(c.id) || 0) : 0;
  const kids = () => (c && data().kids.get(c.id)) || [];
  const hasKids = kids().length > 0;
  const accountId = c?.account_id || ui.catAccount, accName = data().acc.get(accountId)?.name || '';
  const type0 = c?.type || ui.catType;
  // a group can only be a top-level category of the same type in the same account
  const parentOpts = (type: CategoryType) => `<option value="">— None (top-level group)</option>` + data().categories
    .filter(x => x.id !== id && x.type === type && x.account_id === accountId && !(x.parent_id && data().cat.get(x.parent_id)))
    .map(x => `<option value="${esc(x.id)}" ${x.id === c?.parent_id ? 'selected' : ''}>${esc(x.icon + ' ' + x.name)}</option>`).join('');

  openSheet(`<div class="sheet-head">${scene('category', 48)}<h3>${c ? 'Edit category' : 'New category'}${accName ? ` <span class="badge">🏦 ${esc(accName)}</span>` : ''}</h3>${closeBtn}</div>
    <div class="two"><label class="field">Icon (emoji)<input class="input" name="icon" value="${esc(c?.icon || '📦')}" maxlength="8"></label>
    <label class="field">Color<input class="input" type="color" name="color" value="${esc(safeColor(c?.color))}" style="padding:4px;height:40px"></label></div>
    <label class="field">Name<input class="input" name="name" value="${esc(c?.name || '')}" required></label>
    <label class="field">Type<select class="input" name="type"><option value="expense" ${type0 === 'expense' ? 'selected' : ''}>Expense</option><option value="income" ${type0 === 'income' ? 'selected' : ''}>Income</option></select></label>
    <label class="field">Group (parent category)${hasKids ? `<select class="input" disabled><option>Has ${kids().length} sub-categories, so it stays a top-level group</option></select>` : `<select class="input" name="parent">${parentOpts(type0)}</select>`}</label>
    ${c && n ? `<label class="field">Merge into (moves its ${n} transactions, then deletes this category)<select class="input" name="merge"><option value="">—</option>${catOptions('', o => o.id !== c.id && inAcc(o, accountId))}</select></label>` : ''}
    <div class="actions">${c && !n ? '<button class="btn danger left" value="delete" formnovalidate>Delete</button>' : ''}<button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></div>`,

    async (form, action) => {
      const f = fields<CategoryForm>(form);
      // children of a removed group become top-level again
      const orphans = (): Change[] => kids().map(k => ({ table: 'categories', id: k.id, data: { ...strip(k), parent_id: '' } }));
      if (action === 'delete' && c) { await db.putMany([{ table: 'categories', id: c.id, data: strip(c), deleted: true }, ...orphans()]); return; }
      if (c && f.merge?.value) {
        const target = f.merge.value;
        const items: Change[] = data().txs.filter(t => t.category_id === c.id).map(t => ({ table: 'transactions', id: t.id, data: { ...strip(t), category_id: target } }));
        const moved = items.length;
        items.push({ table: 'categories', id: c.id, data: strip(c), deleted: true }, ...orphans());
        await db.putMany(items);
        toast(`Moved ${moved} transactions`);
        return;
      }
      const name = f.name.value.trim();
      if (!name) { toast('Name is required'); return false; }
      if (data().categories.some(x => x.id !== id && x.account_id === accountId && x.name.toLowerCase() === name.toLowerCase())) { toast(`${accName} already has a category named ${name}`); return false; }
      const type = f.type.value as CategoryType, parent_id = hasKids ? '' : (f.parent?.value || '');
      const items: Change[] = [{ table: 'categories', id: c?.id || db.uid(), data: { name, type, icon: f.icon.value.trim() || '📦', color: f.color.value, parent_id, account_id: accountId } }];
      // sub-categories follow their group's type
      for (const k of kids()) if (k.type !== type) items.push({ table: 'categories', id: k.id, data: { ...strip(k), type } });
      await db.putMany(items);
    },
    form => {
      const f = fields<CategoryForm>(form);
      f.type.addEventListener('change', () => { if (f.parent) f.parent.innerHTML = parentOpts(f.type.value as CategoryType); });
    });
}

onClick('edit-category', el => categoryEditor(el.dataset.id));
