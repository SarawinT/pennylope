// Add or edit a transaction. For a new expense Penny shows what it leaves in its budget, and confirms
// what she filed when it's saved.
import { dateField } from '../components/date-field.ts';
import { onClick } from '../app/actions.ts';
import { calcInput } from '../components/calc-input.ts';
import { icon } from '../components/fragments.ts';
import { closeBtn, fields, openSheet, sheet } from '../components/sheet.ts';
import { toast } from '../components/toast.ts';
import * as db from '../data/db.ts';
import { data, inAcc } from '../data/derived.ts';
import { catSuggestions, noteSuggestionsFor, type NoteSugg } from '../data/suggest.ts';
import { budgetFor, spentFor } from '../data/totals.ts';
import { parseAmount, parseDecimal } from '../lib/calc.ts';
import { daysBetween, monthLabel, today } from '../lib/dates.ts';
import { $, $$, $maybe, esc } from '../lib/dom.ts';
import { decimal, money } from '../lib/money.ts';
import type { Mood } from '../penny/avatar.ts';
import { penny, scene } from '../penny/penny.ts';
import { monthEnd, monthOf, thisMonth } from '../state/month.ts';
import { scope } from '../state/scope.ts';
import { strip, type CategoryType, type RowData } from '../types.ts';
import { transferEditor, typeSeg, type TransferPreset } from './transfer.ts';
import { markNew } from '../app/motion.ts';
import { statusOf } from '../data/cards.ts';

interface TxForm {
  amount: HTMLInputElement;
  date: HTMLInputElement;
  account: HTMLSelectElement;
  note: HTMLInputElement;
  excl: HTMLInputElement;
  /** Stock accounts only. */
  symbol: HTMLInputElement;
  qty: HTMLInputElement;
  price: HTMLInputElement;
}

const LAST_ACCOUNT = 'lastAccount';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const isStock = (accountId: string) => data().acc.get(accountId)?.type === 'stock';
const priceLabel = (type: CategoryType) => type === 'expense' ? 'Sell price' : 'Buy price';
/** Shares bought for `amount` at `price` (6 decimals), or 0 when there's no price. */
const sharesFor = (amount: number, price: number) => price > 0 && amount > 0 ? Math.round(amount / price * 1e6) / 1e6 : 0;

/** What's left in the budget covering a category after spending `amount` (minor units), or null when no budget covers it. */
function budgetLeft(catId: string, date: string, amount: number, exceptId = '') {
  const b = budgetFor(catId);
  if (!b) return null;
  const m = monthOf(date);
  return { m, name: data().cat.get(b.category_id)?.name || '', rest: b.amount - spentFor(b, m, exceptId) - amount };
}

/** Open the transfer sheet in place of this one, carrying over what's typed. */
function toTransfer(p: TransferPreset) {
  sheet().close();
  transferEditor(undefined, p, toTx);
}
/** Open the transaction sheet for a new expense or income, carrying over what the transfer sheet had. */
export function toTx(type: CategoryType, p: TransferPreset) {
  sheet().close();
  txEditor(undefined, { type, amount: p.amount, date: p.date, account: p.from, note: p.note });
}

/** Values to start a new transaction with. */
export interface TxPreset { type?: CategoryType; amount?: string; date?: string; account?: string; note?: string; category?: string; card?: string }

/** The account a new transaction starts in: the one asked for, the account shown, the last one used, or the first. */
export function defaultAccount(preferred = '') {
  const { accounts, acc } = data(), last = localStorage.getItem(LAST_ACCOUNT) || '';
  return (acc.has(preferred) ? preferred : '') || scope() || (acc.has(last) ? last : accounts.find(a => !a.archived)?.id) || '';
}

/** Save a new transaction, then Penny says what she filed and what's left in its budget (with Undo). */
export async function fileTx(rec: RowData<'transactions'>) {
  localStorage.setItem(LAST_ACCOUNT, rec.account_id);
  const newId = db.uid();
  markNew(newId);
  await db.put('transactions', newId, rec);
  const { cat, groupOf } = data(), c = cat.get(rec.category_id)!, g = cat.get(groupOf(rec.category_id)), cur = data().acc.get(rec.account_id)?.currency || 'THB';
  let msg = `Noted: ${money(Math.abs(rec.amount), cur)} ${c.name}${g && g.id !== c.id ? `, filed under ${g.name}` : ''}.`;
  let mood: Mood = 'noted';
  const left = rec.amount < 0 && !rec.exclude_report ? budgetLeft(rec.category_id, rec.date, 0) : null;
  if (left) {
    if (left.rest >= 0) msg += ` ${money(left.rest, cur)} left for ${left.name}${left.m === thisMonth() ? ' this month' : ` in ${monthLabel(left.m)}`}.`;
    else { msg += ` ${left.name} is now ${money(-left.rest, cur)} over budget.`; mood = 'shocked'; }
  }
  const k = rec.card_id ? data().card.get(rec.card_id) : undefined;
  if (k) msg += ` On ${k.name}: ${money(statusOf(k).current.total, cur)} this statement so far.`;
  toast(msg, { label: 'Undo', run: () => db.remove('transactions', newId) }, mood);
}

export function txEditor(id?: string, preset: TxPreset = {}) {
  const { accounts, acc } = data();
  const t = id ? db.get('transactions', id) : null;
  if (id && !t) return;
  if (t?.transfer_id) { transferEditor(t.transfer_id, {}, toTx); return; }
  let type: CategoryType = t ? (t.amount > 0 ? 'income' : 'expense') : preset.type || 'expense';
  let catId = t?.category_id || (preset.category && data().cat.get(preset.category)?.type === type ? preset.category : '');
  let picked = !!t || !!catId; // chosen by hand (or an existing entry): suggestions then never change it
  let auto = false; // catId came from a suggestion, so it goes again if the note stops matching
  const defAcc = t?.account_id || defaultAccount(preset.account);
  let accId = defAcc;
  // paid with a credit card ('' = not): one of the cards used from this account
  let cardId = t ? t.card_id || '' : preset.card || '';
  const payOpts = () => {
    const ks = data().cards.filter(k => k.account_id === accId && (!k.archived || k.id === cardId));
    if (!ks.length || isStock(accId)) return '';
    return [['', '💵 Cash / debit'], ...ks.map(k => [k.id, `💳 ${k.name}`])].map(([id, l]) =>
      `<button type="button" data-card="${esc(id)}" class="${id === cardId ? 'on' : ''}" aria-pressed="${id === cardId}">${esc(l)}</button>`).join('');
  };

  // Groups with their sub-categories underneath, as on Categories & Accounts.
  // A search matches a group by its own or its children's names, and a child by its own or its group's.
  const chips = () => {
    const { tree, kids, cat } = data();
    return tree.filter(({ c }) => c.id === catId || (c.type === type && inAcc(c, accId))).map(({ c, depth }) => {
      const q = depth ? [c.name, cat.get(c.parent_id || '')?.name] : [c.name, ...(kids.get(c.id) || []).map(k => k.name)];
      return `<button type="button" class="pick ${depth ? 'kid' : ''} ${c.id === catId ? 'on' : ''}" role="radio" aria-checked="${c.id === catId}" data-cat="${esc(c.id)}" data-q="${esc(q.join(' ').toLowerCase())}">${depth ? '<span class="tree-line" aria-hidden="true">↳</span>' : ''}${icon(c)}<span class="name">${esc(c.name)}</span>${!depth && kids.has(c.id) ? `<span class="badge">${kids.get(c.id)!.length} sub</span>` : ''}</button>`;
    }).join('') || '<span class="muted small">This account has no categories of this type yet. Add them in Categories &amp; Accounts.</span>';
  };
  // The field shows the chosen category (and its group); tapping it opens the picker.
  const chosen = () => {
    const { cat, groupOf } = data(), c = cat.get(catId);
    if (!c) return '<span class="dd-text muted">Pick a category</span>';
    const g = cat.get(groupOf(c.id));
    return `${icon(c)}<span class="dd-text">${esc(c.name)}${g && g.id !== c.id ? ` <span class="muted small">· ${esc(g.name)}</span>` : ''}</span>`;
  };
  const CHEV = '<svg class="dd-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

  openSheet(`
    <div class="sheet-head">${scene('add', 48)}<h3>${t ? 'Edit transaction' : 'New transaction'}</h3>${closeBtn}</div>
    ${t ? '' : `<p class="muted small sheet-sub">${esc(penny().name)} files it and tells you what's left in the budget.</p>`}
    ${t ? `<div class="seg seg-full" id="tx-type">${(['expense', 'income'] as const).map(k => `<button type="button" data-type="${k}" class="t-${k.slice(0, 3)} ${type === k ? 'on' : ''}">${k === 'expense' ? '📤 Expense' : '📥 Income'}</button>`).join('')}</div>` : typeSeg(type)}
    <div class="amount-wrap"><span class="cur" id="tx-cur">${esc(acc.get(defAcc)?.currency || 'THB')}</span>
      <input class="amount-input num t-${type.slice(0, 3)}" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-label="Amount" value="${t ? (Math.abs(t.amount) / 100).toFixed(2).replace(/\.00$/, '') : esc(preset.amount || '')}"></div>
    <div id="tx-stock" ${isStock(defAcc) ? '' : 'hidden'}>
      <label class="field">Symbol<input class="input" name="symbol" value="${esc(t?.symbol || '')}" placeholder="e.g. NVDA" autocomplete="off" autocapitalize="characters" spellcheck="false" style="text-transform:uppercase"></label>
      <div class="two"><label class="field">Shares<input class="input num" name="qty" inputmode="decimal" autocomplete="off" value="${t?.quantity || ''}" placeholder="0"></label>
        <label class="field"><span id="tx-price-label">${priceLabel(type)}</span><input class="input num" name="price" inputmode="decimal" autocomplete="off" value="${t?.price || ''}" placeholder="0.00"></label></div>
    </div>
    <div class="note-wrap"><label class="field">Note<input class="input" name="note" value="${esc(t?.note ?? preset.note ?? '')}" placeholder="What for? (optional)" autocomplete="off" aria-controls="note-sugg"></label>
      <div class="sugg note-sugg" id="note-sugg" role="group" aria-label="Notes you've written before" hidden></div></div>
    <div class="field"><span id="cat-label">Category</span><button type="button" class="input dd-btn cat-btn" id="cat-btn" aria-haspopup="dialog" aria-labelledby="cat-label cat-btn">${chosen()}${CHEV}</button></div>
    <div class="sugg" id="cat-sugg" hidden></div>
    <dialog class="sheet cat-sheet" id="cat-pop" aria-label="Pick a category">
      <div class="sheet-head"><h3>Category</h3><button type="button" class="btn icon" id="cat-close" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
      <input class="input" id="cat-search" type="search" placeholder="Search categories" aria-label="Search categories" autocomplete="off">
      <div class="picklist" id="chips" role="radiogroup" aria-label="Category">${chips()}</div>
    </dialog>
    <div class="two"><label class="field">Date${dateField(t?.date || preset.date || today(), 'name="date" required')}</label>
      <label class="field">Account<select class="input" name="account">${accounts.filter(a => !a.archived || a.id === defAcc).map(a => `<option value="${esc(a.id)}" ${a.id === defAcc ? 'selected' : ''}>${esc(a.name)} (${esc(a.currency)})</option>`).join('')}</select></label></div>
    <div class="field" id="tx-pay-field" ${payOpts() ? '' : 'hidden'}><span id="tx-pay-label">Paid with</span><div class="seg pay-seg" id="tx-pay" role="group" aria-labelledby="tx-pay-label">${payOpts()}</div></div>
    <label class="check small"><input type="checkbox" name="excl" ${t?.exclude_report ? 'checked' : ''}> Exclude from reports</label>
    <div class="penny-note" id="tx-hint" aria-live="polite" hidden></div>
    <div class="actions">${t ? '<button class="btn danger left" value="delete" formnovalidate>Delete</button>' : ''}<button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></div>`,

    async (form, action) => {
      const f = fields<TxForm>(form);
      if (action === 'delete' && t) {
        await db.remove('transactions', t.id);
        toast('Transaction deleted', { label: 'Undo', run: () => db.put('transactions', t.id, strip(t)) });
        return;
      }
      const amt = parseAmount(f.amount.value);
      if (!(amt > 0)) { toast('Enter an amount'); f.amount.focus(); return false; }
      if (!catId) { toast('Pick a category'); return false; }
      if (!inAcc(data().cat.get(catId) || {}, f.account.value)) { toast('That category belongs to another account; pick one of this account’s'); return false; }
      if (!f.account.value) { toast('Create an account first (Categories & Accounts)'); return false; }
      // A stock account's trade fields; other accounts keep whatever the entry already had.
      let stock: Pick<RowData<'transactions'>, 'symbol' | 'quantity' | 'price'> = t ? { symbol: t.symbol || '', quantity: t.quantity || 0, price: t.price || 0 } : {};
      if (isStock(f.account.value)) {
        const price = parseDecimal(f.price.value), qty = parseDecimal(f.qty.value);
        if (Number.isNaN(price)) { toast('Price should be a number'); f.price.focus(); return false; }
        if (Number.isNaN(qty)) { toast('Shares should be a number'); f.qty.focus(); return false; }
        // a buy with a price but no share count: what the amount bought
        stock = { symbol: f.symbol.value.trim().toUpperCase(), price, quantity: qty || (type === 'income' ? sharesFor(amt, price) : 0) };
      }
      const rec: RowData<'transactions'> = {
        date: f.date.value || today(),
        amount: Math.round(amt * 100) * (type === 'income' ? 1 : -1),
        account_id: f.account.value,
        category_id: catId,
        note: f.note.value.trim(),
        exclude_report: f.excl.checked,
        created_at: t?.created_at || Date.now(),
        ...stock,
        card_id: isStock(f.account.value) || !data().cards.some(k => k.id === cardId && k.account_id === f.account.value) ? '' : cardId,
      };
      if (!t) { await fileTx(rec); return; }
      localStorage.setItem(LAST_ACCOUNT, rec.account_id);
      await db.put('transactions', t.id, rec);
      toast('Saved');
    },

    form => {
      const f = fields<TxForm>(form);
      const suggEl = $('#cat-sugg', form);
      // Suggested categories: from past notes like this one (the best is picked for you until you pick one
      // yourself), or with no note yet, the ones you've used most lately.
      const suggest = () => {
        const { fromNote, list } = catSuggestions(f.note.value, type, accId);
        if (t && !fromNote) { suggEl.hidden = true; return; }
        const want = fromNote && list[0] ? list[0].c.id : '';
        if (!picked && want !== catId && (want || auto)) {
          catId = want;
          auto = !!want;
          $$('.pick', chipsEl).forEach(x => { const on = x.dataset.cat === catId; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
          showChosen();
          hint();
        }
        suggEl.hidden = !list.length;
        suggEl.innerHTML = `<span class="muted small">${fromNote ? 'Usually' : 'Recent'}</span>` + list.map(({ c, uses }) =>
          `<button type="button" class="chip ${c.id === catId ? 'on' : ''}" data-sugg="${esc(c.id)}" aria-pressed="${c.id === catId}" title="${fromNote ? `Used ${plural(uses, 'time')} for notes like this` : `Used ${plural(uses, 'time')} lately`}">${icon(c)}${esc(c.name)}</button>`).join('');
      };
      suggEl.addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLElement>('[data-sugg]');
        if (!b) return;
        catId = b.dataset.sugg!;
        picked = true;
        refresh();
      });
      // Notes you've written before, as you type (or, on a new entry, your regular ones): picking one fills
      // in the note, its category, and the amount it was last time if none is typed yet.
      const noteEl = $('#note-sugg', form), wrap = $('.note-wrap', form);
      let notes: NoteSugg[] = [], typedNote = false;
      const showNotes = () => {
        const q = f.note.value;
        notes = t && !typedNote ? [] : noteSuggestionsFor(q, type, accId).filter(n => n.note !== q.trim());
        noteEl.hidden = !notes.length;
        noteEl.innerHTML = notes.map((n, i) => `<button type="button" class="chip" data-note="${i}" title="Last used ${esc(n.last)}${n.uses > 1 ? `, ${plural(n.uses, 'time')} in all` : ''}">${n.c ? icon(n.c) : ''}<span class="nt">${esc(n.note)}</span>${n.cur ? `<span class="amt">${esc(money(n.amount, n.cur))}</span>` : ''}</button>`).join('');
      };
      const hideNotes = () => { noteEl.hidden = true; };
      noteEl.addEventListener('pointerdown', e => e.preventDefault()); // keep the note field focused, so tapping a chip doesn't hide them first
      noteEl.addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLElement>('[data-note]'), n = b && notes[+b.dataset.note!];
        if (!n) return;
        f.note.value = n.note;
        if (!parseAmount(f.amount.value) && n.cur === (data().acc.get(accId)?.currency || '')) f.amount.value = (n.amount / 100).toFixed(2).replace(/\.00$/, '');
        if (n.c) { catId = n.c.id; picked = true; auto = false; }
        cardId = n.card; // paid the same way as last time
        hideNotes();
        refresh();
        f.note.focus();
      });
      f.note.addEventListener('focus', showNotes);
      f.note.addEventListener('input', () => { typedNote = true; showNotes(); });
      f.note.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !noteEl.hidden) { e.preventDefault(); e.stopPropagation(); hideNotes(); }
        if (e.key === 'ArrowDown' && !noteEl.hidden) { e.preventDefault(); $maybe<HTMLElement>('[data-note]', noteEl)?.focus(); }
      });
      noteEl.addEventListener('keydown', e => {
        const all = $$<HTMLElement>('[data-note]', noteEl), i = all.indexOf(document.activeElement as HTMLElement);
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); all[Math.min(i + 1, all.length - 1)]?.focus(); }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? all[i - 1] : f.note).focus(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideNotes(); f.note.focus(); }
      });
      wrap.addEventListener('focusout', e => { if (!wrap.contains(e.relatedTarget as Node | null)) hideNotes(); });

      const chipsEl = $('#chips', form), search = $<HTMLInputElement>('#cat-search', form), hintEl = $('#tx-hint', form);
      const catBtn = $<HTMLButtonElement>('#cat-btn', form), pop = $<HTMLDialogElement>('#cat-pop', form);
      const showChosen = () => { catBtn.innerHTML = chosen() + CHEV; };
      const openPicker = () => {
        search.value = '';
        filter();
        pop.showModal();
        $maybe('.pick.on', chipsEl)?.scrollIntoView({ block: 'center' });
        if (!matchMedia('(pointer: coarse)').matches) search.focus(); // no keyboard popping up on phones
      };
      catBtn.addEventListener('click', openPicker);
      $('#cat-close', form).addEventListener('click', () => pop.close());
      pop.addEventListener('click', e => { if (e.target === pop) pop.close(); }); // tap outside the panel
      pop.addEventListener('close', () => catBtn.focus());
      search.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault(); // pick the only (or first) match instead of submitting the form
        $$('.pick', chipsEl).find(p => !p.hidden)?.click();
      });
      const filter = () => { const q = search.value.toLowerCase(); $$('.pick', chipsEl).forEach(c => { c.hidden = !!q && !c.dataset.q!.includes(q); }); };
      // live line: what this expense leaves in its budget
      const hint = () => {
        const amt = parseAmount(f.amount.value);
        const left = type === 'expense' && catId && !f.excl.checked && amt > 0 ? budgetLeft(catId, f.date.value || today(), Math.round(amt * 100), t?.id) : null;
        if (!left) { hintEl.hidden = true; return; }
        const cur = data().acc.get(accId)?.currency || 'THB', now = left.m === thisMonth();
        hintEl.textContent = left.rest >= 0
          ? `After this, ${left.name} has ${money(left.rest, cur)} left${now ? ` for the next ${plural(daysBetween(today(), monthEnd(left.m)) + 1, 'day')}` : ` in ${monthLabel(left.m)}`}.`
          : `This puts ${left.name} ${money(-left.rest, cur)} over budget${now ? ' this month' : ''}.`;
        hintEl.classList.toggle('over', left.rest < 0);
        hintEl.hidden = false;
      };
      const showPay = () => { const h = payOpts(); $('#tx-pay', form).innerHTML = h; $('#tx-pay-field', form).hidden = !h; };
      const refresh = () => { chipsEl.innerHTML = chips(); filter(); showChosen(); hint(); suggest(); stockHint(); showPay(); };
      $('#tx-pay', form).addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLElement>('[data-card]');
        if (!b) return;
        cardId = b.dataset.card || '';
        showPay();
      });
      // stock accounts: the price says buy or sell, and a buy shows the shares its amount gets
      const stockHint = () => {
        $('#tx-price-label', form).textContent = priceLabel(type);
        const n = type === 'income' ? sharesFor(parseAmount(f.amount.value), parseDecimal(f.price.value)) : 0;
        f.qty.placeholder = n ? `≈ ${decimal(n)}` : '0';
      };

      $('#tx-type', form).addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLButtonElement>('button');
        if (!b) return;
        if (b.dataset.type === 'transfer') { toTransfer({ amount: f.amount.value, date: f.date.value, from: f.account.value, note: f.note.value }); return; }
        type = b.dataset.type as CategoryType;
        $$('#tx-type button', form).forEach(x => x.classList.toggle('on', x === b));
        f.amount.className = 'amount-input num t-' + type.slice(0, 3);
        if (data().cat.get(catId)?.type !== type) catId = '';
        if (!catId) picked = false;
        refresh();
      });
      chipsEl.addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLElement>('.pick');
        if (!b) return;
        catId = b.dataset.cat!;
        picked = true;
        $$('.pick', chipsEl).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
        showChosen();
        hint();
        suggest();
        pop.close();
      });
      calcInput(f.amount);
      search.addEventListener('input', filter);
      f.amount.addEventListener('input', () => { hint(); stockHint(); });
      f.price.addEventListener('input', stockHint);
      f.note.addEventListener('input', suggest);
      f.date.addEventListener('change', hint);
      f.excl.addEventListener('change', hint);
      f.account.addEventListener('change', () => {
        accId = f.account.value;
        $('#tx-stock', form).hidden = !isStock(accId);
        $('#tx-cur', form).textContent = data().acc.get(accId)?.currency || '';
        // switch to the new account's category with the same name, if it has one
        const cur = data().cat.get(catId);
        if (cur && !inAcc(cur, accId)) catId = data().categories.find(c => inAcc(c, accId) && c.type === cur.type && c.name.toLowerCase() === cur.name.toLowerCase())?.id || '';
        if (!catId) picked = false;
        if (data().card.get(cardId)?.account_id !== accId) cardId = '';
        refresh();
      });
      hint();
      suggest();
      stockHint();
      if (!t && (matchMedia('(min-width: 900px)').matches || matchMedia('(pointer: coarse)').matches)) f.amount.focus();
    });
}

onClick('edit-tx', el => txEditor(el.dataset.id));
