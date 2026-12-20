// Quick-add on Overview (phone and desktop): one line like "lunch 120 yesterday". Penny reads the amount, date and account,
// picks the category from past notes, shows what she understood, and files it on Add (with Undo). Anything
// she can't tell (no category yet) opens the full sheet with what she read filled in.
import { catSuggestions } from '../data/suggest.ts';
import { data } from '../data/derived.ts';
import { defaultAccount, fileTx, txEditor } from '../editors/transaction.ts';
import { dayLabel, today } from '../lib/dates.ts';
import { $, esc } from '../lib/dom.ts';
import { money } from '../lib/money.ts';
import { parseQuick } from '../lib/quick.ts';
import { ava } from '../penny/penny.ts';
import type { CategoryType } from '../types.ts';
import { icon } from './fragments.ts';
import { toast } from './toast.ts';

/** What's typed, kept across re-renders (a sync can redraw the page). */
let draft = '';
/** A category tapped in the preview, for the note it was chosen for. */
let chosen: { note: string; id: string } | null = null;

/** Everything Penny read from the line. */
function read(text: string) {
  const { accounts, acc } = data();
  const q = parseQuick(text, today(), accounts.filter(a => !a.archived));
  const accId = defaultAccount(q.account);
  // a plus sign means income; so does a note you've only ever used for income ("salary")
  let type: CategoryType = q.income ? 'income' : 'expense';
  let sugg = catSuggestions(q.note, type, accId);
  if (!q.income && q.note && !sugg.list.length) {
    const inc = catSuggestions(q.note, 'income', accId);
    if (inc.list.length) { type = 'income'; sugg = inc; }
  }
  const list = sugg.fromNote ? sugg.list : [];
  const catId = chosen && chosen.note === q.note && list.some(s => s.c.id === chosen!.id) ? chosen.id : list[0]?.c.id || '';
  return { q, accId, cur: acc.get(accId)?.currency || 'THB', type, list, catId };
}

export function quickAdd() {
  return `<form class="card quick" id="quick" autocomplete="off" aria-label="Quick add">
    <div class="quick-row">${ava('noted', 30)}<input class="input" id="quick-in" placeholder="Lunch 120, grab 85 yesterday…" aria-keyshortcuts="/" enterkeyhint="send" aria-label="Quick add: what and how much" aria-describedby="quick-prev" value="${esc(draft)}"><button class="btn primary">Add</button></div>
    <div class="quick-prev small" id="quick-prev" aria-live="polite"></div>
  </form>`;
}

function preview(root: HTMLElement) {
  const el = $('#quick-prev', root);
  if (!draft.trim()) { el.innerHTML = '<span class="muted">Type what and how much. Penny files it for you.<span class="desktop-only"> Press <kbd>/</kbd> to start typing here from anywhere on Overview.</span></span>'; return; }
  const r = read(draft), { acc } = data();
  const parts = [
    r.q.amount === null ? '<span class="qp warn">No amount yet</span>' : `<span class="qp t-${r.type.slice(0, 3)}">${r.type === 'income' ? '📥' : '📤'} ${esc(money(Math.round(r.q.amount * 100), r.cur))}</span>`,
    `<span class="qp">📅 ${esc(r.q.date === today() ? 'Today' : dayLabel(r.q.date))}</span>`,
    data().accounts.filter(a => !a.archived).length > 1 ? `<span class="qp">🏦 ${esc(acc.get(r.accId)?.name || '')}</span>` : '',
  ];
  const cats = r.list.map(({ c }) => `<button type="button" class="chip ${c.id === r.catId ? 'on' : ''}" data-qcat="${esc(c.id)}" aria-pressed="${c.id === r.catId}">${icon(c)}${esc(c.name)}</button>`).join('');
  el.innerHTML = `<div class="qp-row">${parts.join('')}</div>`
    + (cats ? `<div class="sugg">${cats}</div>` : `<div class="muted">${r.q.note ? `No category for “${esc(r.q.note)}” yet: Add opens the full form.` : 'Add a word or two so Penny can pick the category.'}</div>`);
}

export function mountQuick(root: HTMLElement) {
  const form = root.querySelector<HTMLFormElement>('#quick');
  if (!form) return;
  const input = $<HTMLInputElement>('#quick-in', form);
  preview(form);
  input.addEventListener('input', () => { draft = input.value; preview(form); });
  form.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-qcat]');
    if (!b) return;
    chosen = { note: read(draft).q.note, id: b.dataset.qcat! };
    preview(form);
  });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!draft.trim()) { input.focus(); return; }
    const r = read(draft);
    if (r.q.amount === null) { toast('Add how much, like “lunch 120”'); input.focus(); return; }
    const done = () => { draft = ''; chosen = null; input.value = ''; preview(form); };
    if (!r.catId) {
      // Penny can't tell the category: the full form, with what she read
      txEditor(undefined, { type: r.type, amount: String(r.q.amount), date: r.q.date, account: r.accId, note: r.q.note });
      done();
      return;
    }
    done();
    input.blur();
    await fileTx({
      date: r.q.date, amount: Math.round(r.q.amount * 100) * (r.type === 'income' ? 1 : -1), account_id: r.accId,
      category_id: r.catId, note: r.q.note, exclude_report: false, created_at: Date.now(),
    });
  });
}

/** Put the cursor in the quick-add line (the home-screen shortcut "Quick add", or / on Overview). */
export function focusQuick() { document.querySelector<HTMLInputElement>('#quick-in')?.focus(); }
