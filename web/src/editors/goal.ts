// Add or edit a savings goal, and set money aside for one (or take it back out).
import { onClick } from '../app/actions.ts';
import { calcInput } from '../components/calc-input.ts';
import { closeBtn, fields, openSheet } from '../components/sheet.ts';
import { toast } from '../components/toast.ts';
import * as db from '../data/db.ts';
import { data } from '../data/derived.ts';
import { goalStatus } from '../data/goals.ts';
import { parseAmount } from '../lib/calc.ts';
import { addDays, today } from '../lib/dates.ts';
import { $, $$, esc, safeColor } from '../lib/dom.ts';
import { money } from '../lib/money.ts';
import { scene } from '../penny/penny.ts';
import { monthStart, thisMonth } from '../state/month.ts';
import { scope } from '../state/scope.ts';
import { strip, type Change, type GoalMode } from '../types.ts';
import { transferEditor } from './transfer.ts';
import { toTx } from './transaction.ts';

interface GoalForm {
  name: HTMLInputElement;
  icon: HTMLInputElement;
  account: HTMLSelectElement;
  target: HTMLInputElement;
  deadline: HTMLInputElement;
  start: HTMLInputElement;
  archived: HTMLInputElement;
}

const ICONS = ['🎯', '✈️', '🏖️', '🏠', '🚗', '💻', '📱', '🎓', '💍', '🎁', '🛟', '🐷'];
export const GOAL_COLORS = ['#0f8a43', '#1c9ad6', '#2c3e66', '#8e44ad', '#e84393', '#e5674a', '#f2a33a'];
const MODES: [GoalMode, string, string][] = [
  ['saved', '🐷 Set aside', 'You set money aside in this account as you go. Nothing moves: balances and reports stay as they are.'],
  ['account', '🏦 Whole account', 'The account is kept for this goal: its whole balance counts. Fill it with transfers.'],
];

export function goalEditor(id?: string) {
  const g = id ? db.get('goals', id) : null, { accounts, acc } = data();
  if (id && !g) return;
  if (!accounts.length) { toast('Create an account first (Categories & Accounts)'); return; }
  let mode: GoalMode = g?.mode || 'saved', color = g?.color || GOAL_COLORS[0];
  const defAcc = g?.account_id || scope() || accounts.find(a => !a.archived)?.id || '';
  const used = g ? (data().goalEntries.get(g.id) || []).length : 0;
  const cur = (accId: string) => acc.get(accId)?.currency || 'THB';

  openSheet(`<div class="sheet-head">${scene('goal', 48)}<h3>${g ? 'Edit goal' : 'New goal'}</h3>${closeBtn}</div>
    <div class="goal-name"><label class="field icon-field">Icon<input class="input" name="icon" value="${esc(g?.icon || '🎯')}" maxlength="8" aria-label="Icon"></label>
      <label class="field">Name<input class="input" name="name" value="${esc(g?.name || '')}" placeholder="e.g. Japan trip" required></label></div>
    <div class="icon-picks" role="group" aria-label="Pick an icon">${ICONS.map(i => `<button type="button" class="chip" data-icon="${i}">${i}</button>`).join('')}</div>
    <div class="two"><label class="field"><span>Target (<span id="g-cur">${esc(cur(defAcc))}</span>)</span><input class="input" name="target" inputmode="decimal" autocomplete="off" value="${g ? g.target / 100 : ''}" placeholder="0" required></label>
      <label class="field">By (optional)<input class="input" type="date" name="deadline" value="${esc(g?.deadline || '')}"></label></div>
    <label class="field">Account<select class="input" name="account">${accounts.filter(a => !a.archived || a.id === defAcc).map(a => `<option value="${esc(a.id)}" ${a.id === defAcc ? 'selected' : ''}>${esc(a.name)} (${esc(a.currency)})</option>`).join('')}</select></label>
    <div class="field"><span class="muted small">How it adds up</span><div class="seg" id="g-mode" role="group" aria-label="How progress is measured">${MODES.map(([k, l]) => `<button type="button" data-mode="${k}" class="t-acc ${mode === k ? 'on' : ''}" aria-pressed="${mode === k}">${l}</button>`).join('')}</div>
      <p class="muted small" id="g-mode-help" style="margin:4px 0 0"></p></div>
    ${g ? '' : `<label class="field" id="g-start"><span>Already set aside (optional)</span><input class="input" name="start" inputmode="decimal" autocomplete="off" placeholder="0"></label>`}
    <div class="field"><span class="muted small">Colour</span><div class="swatches" id="g-colors">${GOAL_COLORS.map(c => `<button type="button" class="swatch ${c === color ? 'on' : ''}" style="--sw:${c}" data-color="${c}" aria-label="Colour ${c}" aria-pressed="${c === color}"></button>`).join('')}</div></div>
    ${g ? `<label class="check small"><input type="checkbox" name="archived" ${g.archived ? 'checked' : ''}> Archived (hidden from Home and the goal list)</label>` : ''}
    <div class="actions">${g ? '<button class="btn danger left" value="delete" formnovalidate>Delete</button>' : ''}<button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></div>`,

    async (form, action) => {
      const f = fields<GoalForm>(form);
      if (action === 'delete' && g) {
        if (used && !confirm(`Delete “${g.name}” and its ${used} set-aside ${used === 1 ? 'entry' : 'entries'}?`)) return false;
        const entries = data().goalEntries.get(g.id) || [];
        const items: Change[] = [{ table: 'goals', id: g.id, data: strip(g), deleted: true }, ...entries.map((e): Change => ({ table: 'goal_entries', id: e.id, data: strip(e), deleted: true }))];
        await db.putMany(items);
        toast('Goal deleted', { label: 'Undo', run: () => db.putMany(items.map(c => ({ ...c, deleted: false }))) });
        return;
      }
      const name = f.name.value.trim(), target = parseAmount(f.target.value);
      if (!name) { toast('Give the goal a name'); f.name.focus(); return false; }
      if (data().goals.some(x => x.id !== g?.id && x.name.toLowerCase() === name.toLowerCase())) { toast('There is already a goal with that name'); return false; }
      if (!(target > 0)) { toast('Enter a target'); f.target.focus(); return false; }
      if (!f.account.value) { toast('Pick an account'); return false; }
      const gid = g?.id || db.uid();
      const items: Change[] = [{ table: 'goals', id: gid, data: {
        name, icon: f.icon.value.trim() || '🎯', color, account_id: f.account.value, mode, target: Math.round(target * 100),
        deadline: f.deadline.value, archived: g ? f.archived.checked : false, sort: g?.sort ?? data().goals.length,
      } }];
      const start = !g && mode === 'saved' ? parseAmount(f.start.value) : 0;
      // dated just before this month: it counts toward the goal, not toward this month's pace
      if (start > 0) items.push({ table: 'goal_entries', id: db.uid(), data: { goal_id: gid, date: addDays(monthStart(thisMonth()), -1), amount: Math.round(start * 100), note: 'Starting amount' } });
      await db.putMany(items);
      toast(g ? 'Saved' : `New goal: ${name}. I'll keep an eye on it.`, null, g ? undefined : 'happy');
    },

    form => {
      const f = fields<GoalForm>(form), help = $('#g-mode-help', form);
      const showMode = () => {
        help.textContent = MODES.find(m => m[0] === mode)![2];
        const s = form.querySelector<HTMLElement>('#g-start');
        if (s) s.hidden = mode !== 'saved';
      };
      $('#g-mode', form).addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLButtonElement>('button');
        if (!b) return;
        mode = b.dataset.mode as GoalMode;
        $$('#g-mode button', form).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        showMode();
      });
      $('#g-colors', form).addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLButtonElement>('button');
        if (!b) return;
        color = safeColor(b.dataset.color);
        $$('#g-colors button', form).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
      });
      $('.icon-picks', form).addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLButtonElement>('button');
        if (b) f.icon.value = b.dataset.icon!;
      });
      f.account.addEventListener('change', () => { $('#g-cur', form).textContent = cur(f.account.value); });
      calcInput(f.target);
      if (f.start) calcInput(f.start);
      showMode();
      if (!g) f.name.focus();
    });
}

interface EntryForm { amount: HTMLInputElement; date: HTMLInputElement; note: HTMLInputElement }

/** Set money aside for a saved-mode goal (sign 1) or take it out (-1); or edit an entry. */
export function entryEditor(goalId: string, sign: 1 | -1 = 1, entryId?: string) {
  const g = db.get('goals', goalId), e = entryId ? db.get('goal_entries', entryId) : null;
  if (!g || (entryId && !e)) return;
  let dir: 1 | -1 = e ? (e.amount < 0 ? -1 : 1) : sign;
  const st = goalStatus(g), cur = st.cur;
  openSheet(`<div class="sheet-head">${scene('budgets', 48)}<h3>${esc(g.icon)} ${esc(g.name)}</h3>${closeBtn}</div>
    <p class="muted small sheet-sub">${money(st.progress, cur)} of ${money(g.target, cur)} set aside in ${esc(data().acc.get(g.account_id)?.name || '')}. Nothing moves between accounts.</p>
    <div class="seg" id="e-dir">${([[1, '🐷 Set aside', 'inc'], [-1, '↩️ Take out', 'exp']] as const).map(([d, l, c]) => `<button type="button" data-dir="${d}" class="t-${c} ${dir === d ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="amount-wrap"><span class="cur">${esc(cur)}</span><input class="amount-input num t-${dir > 0 ? 'inc' : 'exp'}" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-label="Amount" value="${e ? Math.abs(e.amount) / 100 : ''}"></div>
    <div class="two"><label class="field">Date<input class="input" type="date" name="date" value="${esc(e?.date || today())}" required></label>
      <label class="field">Note<input class="input" name="note" value="${esc(e?.note || '')}" placeholder="Optional"></label></div>
    <div class="actions">${e ? '<button class="btn danger left" value="delete" formnovalidate>Delete</button>' : ''}<button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></div>`,

    async (form, action) => {
      const f = fields<EntryForm>(form);
      if (action === 'delete' && e) {
        await db.remove('goal_entries', e.id);
        toast('Entry deleted', { label: 'Undo', run: () => db.put('goal_entries', e.id, strip(e)) });
        return;
      }
      const amt = parseAmount(f.amount.value);
      if (!(amt > 0)) { toast('Enter an amount'); f.amount.focus(); return false; }
      const amount = Math.round(amt * 100) * dir, id = e?.id || db.uid();
      await db.put('goal_entries', id, { goal_id: g.id, date: f.date.value || today(), amount, note: f.note.value.trim() });
      if (e) { toast('Saved'); return; }
      const now = goalStatus(g);
      const msg = dir > 0
        ? now.reached ? `${money(amount, cur)} set aside. You reached ${g.name}! 🎉` : `${money(amount, cur)} set aside for ${g.name}. ${Math.floor(now.p * 100)}% there.`
        : `Took ${money(-amount, cur)} out of ${g.name}. ${money(now.progress, cur)} left in it.`;
      toast(msg, { label: 'Undo', run: () => db.remove('goal_entries', id) }, dir > 0 ? 'happy' : 'noted');
    },

    form => {
      const f = fields<EntryForm>(form);
      $('#e-dir', form).addEventListener('click', ev => {
        const b = (ev.target as Element).closest<HTMLButtonElement>('button');
        if (!b) return;
        dir = +b.dataset.dir! as 1 | -1;
        $$('#e-dir button', form).forEach(x => x.classList.toggle('on', x === b));
        f.amount.className = 'amount-input num t-' + (dir > 0 ? 'inc' : 'exp');
      });
      calcInput(f.amount);
      if (!e && (matchMedia('(min-width: 900px)').matches || matchMedia('(pointer: coarse)').matches)) f.amount.focus();
    });
}

onClick('new-goal', () => goalEditor());
onClick('edit-goal', el => goalEditor(el.dataset.id));
onClick('goal-add', el => entryEditor(el.dataset.id!, 1));
onClick('goal-take', el => entryEditor(el.dataset.id!, -1));
onClick('goal-entry', el => entryEditor(el.dataset.goal!, 1, el.dataset.id));
// account mode: a transfer into the goal's account
onClick('goal-transfer', el => {
  const g = db.get('goals', el.dataset.id!);
  if (g) transferEditor(undefined, { to: g.account_id, from: data().accounts.find(a => a.id !== g.account_id && !a.archived)?.id, note: g.name }, toTx);
});
