// Transactions: a month or a range, filtered by search, category and type.
import { onChange, onClick, onInput } from '../app/actions.ts';
import { defineView, render } from '../app/router.ts';
import { keyOptions, monthNav, scopePicker, txGroups } from '../components/fragments.ts';
import { phoneSync } from '../components/sync-indicator.ts';
import { curOf, data, idsFor, peerOf } from '../data/derived.ts';
import { $, esc } from '../lib/dom.ts';
import { money } from '../lib/money.ts';
import { txRange } from '../state/ranges.ts';
import { currency, scope } from '../state/scope.ts';
import { ui, type TxFilter, type TxMode } from '../state/ui.ts';
import type { Transaction } from '../types.ts';
import { scene } from '../penny/penny.ts';

function filteredTx() {
  const f = ui.tx, [from, to] = txRange(), q = f.q.trim().toLowerCase(), { cat, acc } = data(), sc = scope();
  const cats = f.category ? idsFor(f.category, f.exactCat) : null;
  // a transfer is found by "transfer" or the other account's name
  const label = (t: Transaction) => t.transfer_id ? 'transfer ' + (acc.get(peerOf(t)?.account_id || '')?.name || '').toLowerCase() : (cat.get(t.category_id)?.name || '').toLowerCase();
  return data().txs.filter(t => {
    if (t.date < from || t.date > to) return false;
    if (sc && t.account_id !== sc) return false;
    if (cats && !cats.has(t.category_id)) return false;
    if (f.symbol && t.symbol !== f.symbol) return false;
    if (f.card && t.card_id !== f.card) return false;
    if (f.type === 'income' && (t.amount <= 0 || t.transfer_id)) return false;
    if (f.type === 'expense' && (t.amount >= 0 || t.transfer_id)) return false;
    if (f.type === 'transfer' && !t.transfer_id) return false;
    if (q && !((t.note || '').toLowerCase().includes(q) || (t.symbol || '').toLowerCase().includes(q) || label(t).includes(q) || String(Math.abs(t.amount) / 100).includes(q))) return false;
    return true;
  });
}

defineView('transactions', {
  html() {
    const f = ui.tx, list = filteredTx(), cur = currency();
    let inc = 0, exp = 0;
    for (const t of list) if (!t.exclude_report && !t.transfer_id && curOf(t) === cur) { if (t.amount > 0) inc += t.amount; else exp -= t.amount; }
    const modes: [TxMode, string][] = [['month', 'Month'], ['all', 'All time']];
    return `<div class="page-head">${scene('transactions', 56)}<h1>Transactions</h1>${phoneSync()}${scopePicker()}
      <div class="seg" role="group" aria-label="Range">${modes.map(([k, l]) => `<button data-action="tx-mode" data-mode="${k}" class="t-acc ${f.mode === k ? 'on' : ''}">${l}</button>`).join('')}${f.mode === 'range' ? `<button class="on" data-action="tx-mode" data-mode="range">${esc(f.from)} → ${esc(f.to)}</button>` : ''}</div></div>
    <div class="toolbar">
      ${ui.back ? `<button class="btn back-btn" data-action="tx-back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>${esc(BACK_LABEL[ui.back.route] || 'Back')}</button>` : ''}
      ${f.mode === 'month' ? monthNav(ui.month, 'month') : ''}
      <input class="input" type="search" placeholder="Search note, category, symbol, amount" value="${esc(f.q)}" data-action="tx-q" aria-label="Search">
      <select class="input" data-action="tx-filter" data-key="category" data-clearable aria-label="Category"><option value="">All categories</option>${keyOptions(f.category, scope())}</select>
      <select class="input" data-action="tx-filter" data-key="type" data-clearable aria-label="Type"><option value="">All types</option><option value="expense" ${f.type === 'expense' ? 'selected' : ''}>Expense</option><option value="income" ${f.type === 'income' ? 'selected' : ''}>Income</option><option value="transfer" ${f.type === 'transfer' ? 'selected' : ''}>Transfers</option></select>
      ${data().cards.length ? `<select class="input" data-action="tx-filter" data-key="card" data-clearable aria-label="Paid with"><option value="">Any payment</option>${data().cards.map(k => `<option value="${esc(k.id)}" ${f.card === k.id ? 'selected' : ''}>💳 ${esc(k.name)}</option>`).join('')}</select>` : ''}
    </div>
    ${f.symbol ? `<div class="report-filter"><span class="ico">📈</span><span class="grow">Trades of <b>${esc(f.symbol)}</b></span><button class="btn icon small" data-action="tx-symbol-clear" aria-label="Show all transactions" title="Show all transactions"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>` : ''}
    <div class="summary-strip"><span class="muted">📥 Income <b class="inc">${money(inc, cur)}</b></span><span class="muted">📤 Expense <b class="exp">${money(exp, cur)}</b></span><span class="muted">📊 Net <b class="${inc - exp >= 0 ? 'inc' : 'exp'}">${money(inc - exp, cur, { sign: true })}</b></span><span class="muted">${list.length} transactions</span></div>
    <div id="tx-groups">${txGroups(list.slice(0, f.limit))}</div>
    ${list.length > f.limit ? `<div style="text-align:center;margin:16px"><button class="btn" data-action="tx-more">Show more (${list.length - f.limit} left)</button></div>` : ''}`;
  },
});

const BACK_LABEL: Record<string, string> = { '': 'Overview', reports: 'Reports', budgets: 'Budgets', goals: 'Goals', manage: 'Categories' };
// the page that opened Transactions; the browser's Back does the same (app/router.ts puts the scroll back)
onClick('tx-back', () => { if (ui.back) location.hash = '#/' + ui.back.route; });

onClick('tx-mode', el => { ui.tx.mode = el.dataset.mode as TxMode; ui.tx.limit = 200; render(); });
onClick('tx-more', () => { ui.tx.limit += 300; render(); });
onClick('tx-symbol-clear', () => { ui.tx.symbol = ''; render(); });
onChange('tx-filter', el => {
  const key = el.dataset.key as 'category' | 'type' | 'card';
  if (key === 'category') { ui.tx.category = el.value; ui.tx.exactCat = false; }
  else if (key === 'card') ui.tx.card = el.value;
  else ui.tx.type = el.value as TxFilter['type'];
  ui.tx.limit = 200;
  render();
});

// search as you type: redraw just the list so focus stays in the box; the full page follows on change
let qTimer: ReturnType<typeof setTimeout> | undefined;
onInput('tx-q', el => {
  ui.tx.q = el.value;
  ui.tx.limit = 200;
  clearTimeout(qTimer);
  qTimer = setTimeout(() => { $('#tx-groups').innerHTML = txGroups(filteredTx().slice(0, ui.tx.limit)); }, 150);
});
onChange('tx-q', () => render());
