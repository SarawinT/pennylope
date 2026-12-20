// Pieces of HTML several pages share, and the actions they carry.
import { onChange, onClick } from '../app/actions.ts';
import { render, route } from '../app/router.ts';
import { curOf, data, inAcc, peerOf } from '../data/derived.ts';
import { budgetStatus, type Totals } from '../data/totals.ts';
import { addMonths, dayLabel, monthLabel, shortDate } from '../lib/dates.ts';
import { esc, safeColor } from '../lib/dom.ts';
import { decimal, money } from '../lib/money.ts';
import { hideTip, showTip } from './charts.ts';
import { monthEnd, monthFrac, monthStart, startDay } from '../state/month.ts';
import { currency, scope, setScope } from '../state/scope.ts';
import { showTxRange, ui } from '../state/ui.ts';
import type { Account, Category, Transaction } from '../types.ts';

// ---- month and scope pickers --------------------------------------------------------------

/** ‹ December 2026 › with the period's dates when months don't start on the 1st. action: 'month' or 'budget-month'. */
export function monthNav(m: string, action: 'month' | 'budget-month') {
  return `<div class="month-nav"><button class="btn icon" data-action="${action}" data-step="-1" aria-label="Previous month"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>
  <span class="label">${esc(monthLabel(m))}${startDay() > 1 ? `<span class="range">${esc(shortDate(monthStart(m)))} – ${esc(shortDate(monthEnd(m)))}</span>` : ''}</span>
  <button class="btn icon" data-action="${action}" data-step="1" aria-label="Next month"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button></div>`;
}
onClick('month', el => { ui.month = addMonths(ui.month, +el.dataset.step!); render(); });
onClick('budget-month', el => { ui.budgetMonth = addMonths(ui.budgetMonth, +el.dataset.step!); render(); });


export const accIcon = (a: Account) => (a.currency === 'THB' ? '🏦' : a.currency === 'USD' ? '💵' : '💳');

/** Account picker for the page head. */
export function scopePicker() {
  const { accounts } = data(), sc = scope();
  if (accounts.length < 2) return '';
  return `<select class="input scope-pick" data-action="scope" aria-label="Account">${accounts
    .filter(a => !a.archived || a.id === sc)
    .map(a => `<option value="${esc(a.id)}" ${a.id === sc ? 'selected' : ''}>${accIcon(a)} ${esc(a.name)} · ${esc(a.currency)}</option>`).join('')}</select>`;
}
onChange('scope', el => { setScope(el.value); render(); });
onClick('scope-set', el => { setScope(el.dataset.id || ''); render(); });

// ---- category options -----------------------------------------------------------------------

const indent = (depth: number) => (depth ? '    ↳ ' : '');

/** <option>s by key: one account's tree, or all accounts' categories merged by name. */
export function keyOptions(sel: string, accountId: string) {
  const { tree, kids, kidKeys, rep, groupOf } = data(), seen = new Set<string>(), rows: [string, number][] = [];
  for (const { c } of tree) {
    if (groupOf(c.id) !== c.id || (accountId && !inAcc(c, accountId))) continue;
    const k = c.name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k); rows.push([k, 0]);
    const children = accountId ? (kids.get(c.id) || []).map(x => x.name.toLowerCase()) : [...(kidKeys.get(k) || [])];
    for (const x of children) if (!seen.has(x)) { seen.add(x); rows.push([x, 1]); }
  }
  return rows.map(([k, depth]) => { const c = rep.get(k)!; return `<option value="${esc(k)}" ${k === sel ? 'selected' : ''}>${indent(depth)}${esc(c.icon + ' ' + c.name)}</option>`; }).join('');
}

/** <option>s by category id, groups followed by their sub-categories. */
export const catOptions = (sel: string, filter: (c: Category) => boolean = () => true) => data().tree.filter(({ c }) => filter(c))
  .map(({ c, depth }) => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${indent(depth)}${esc(c.icon + ' ' + c.name)}</option>`).join('');

// ---- rows and cards -------------------------------------------------------------------------

/** A category's emoji on a tint of its colour. */
export function icon(c: Category | undefined) {
  const col = safeColor(c?.color);
  return `<span class="ico" style="background:color-mix(in srgb, ${col} 18%, transparent)">${esc(c?.icon || '❔')}</span>`;
}

/** A stat card. value and sub are HTML. */
export function stat(label: string, value: string, sub = '', cls = '', em = '', tone = '') {
  return `<div class="card stat ${tone}"><div class="label">${em ? `<span class="em">${em}</span>` : ''}${esc(label)}</div><div class="value ${cls}">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
}

/** One leg of a transfer: "Transfer to Port USD", in neutral colours. */
function transferRow(t: Transaction) {
  const { acc, accounts } = data(), a = acc.get(t.account_id), peer = peerOf(t), other = acc.get(peer?.account_id || '');
  const title = `Transfer ${t.amount < 0 ? 'to' : 'from'} ${other?.name || 'another account'}`;
  const meta = [t.note, accounts.length > 1 && !scope() ? a?.name : ''].filter(Boolean).join(' · ');
  return `<button class="tx transfer" data-action="edit-tx" data-id="${esc(t.id)}">
    <span class="ico xfer-ico" aria-hidden="true">🔁</span>
    <span class="main"><div class="title">${esc(title)}</div><div class="meta">${esc(meta)}</div></span>
    <span class="amount xfer">${money(t.amount, a?.currency, { sign: true })}</span></button>`;
}

/** "Buy 0.541 @ 149.12" for a stock trade with a quantity or price, else ''. */
export function tradeLine(t: Transaction) {
  if (!t.quantity && !t.price) return '';
  return [t.amount < 0 ? 'Sell' : 'Buy', t.quantity ? decimal(t.quantity) : '', t.price ? `@ ${decimal(t.price, 4)}` : ''].filter(Boolean).join(' ');
}

export function txRow(t: Transaction) {
  if (t.transfer_id) return transferRow(t);
  const { cat, acc, accounts } = data();
  const c = cat.get(t.category_id), a = acc.get(t.account_id), k = t.card_id ? data().card.get(t.card_id) : undefined;
  const meta = [tradeLine(t), t.note, accounts.length > 1 && !scope() ? a?.name : ''].filter(Boolean).join(' · ');
  return `<button class="tx ${t.exclude_report ? 'excluded' : ''}" data-action="edit-tx" data-id="${esc(t.id)}">
    ${icon(c)}
    <span class="main"><div class="title">${esc(c?.name || 'Uncategorized')}${t.symbol ? `<span class="badge">${esc(t.symbol)}</span>` : ''}${k ? `<span class="badge card-badge" style="--cc:${safeColor(k.color)}" title="Paid with ${esc(k.name)}">💳 ${esc(k.name)}</span>` : ''}${t.exclude_report ? '<span class="badge">excluded</span>' : ''}</div>
    <div class="meta">${esc(meta)}</div></span>
    <span class="amount ${t.amount > 0 ? 'pos' : 'neg'}">${money(t.amount, a?.currency, { sign: t.amount > 0 })}</span></button>`;
}

/** Transactions under a heading per day, with each day's net. */
export function txGroups(list: Transaction[]) {
  if (!list.length) return `<div class="empty">No transactions</div>`;
  const cur = currency();
  let out = '', day: string | null = null, buf: string[] = [], sum = 0;
  const flush = () => {
    if (!day) return;
    out += `<section class="tx-day"><div class="tx-day-head"><span>${esc(dayLabel(day))}</span><span class="num ${sum > 0 ? 'inc' : sum < 0 ? 'exp' : ''}">${money(sum, cur, { sign: true })}</span></div><div class="tx-list">${buf.join('')}</div></section>`;
  };
  for (const t of list) {
    if (t.date !== day) { flush(); day = t.date; buf = []; sum = 0; }
    buf.push(txRow(t));
    if (!t.exclude_report && !t.transfer_id && curOf(t) === cur) sum += t.amount;
  }
  flush();
  return out;
}

/**
 * Category breakdown as bars, rolled up into groups; groups expand to show their sub-categories.
 * byCategory lists every category on its own instead (Reports narrowed to one group or category).
 */
export function catBars(T: Totals, kind: 'inc' | 'exp', cur: string, limit = Infinity, byCategory = false) {
  const { rep, kidKeys } = data();
  const rows = [...(byCategory ? T.byCat : T.byGroup).entries()].map(([id, v]) => ({ id, v: v[kind] })).filter(r => r.v > 0).sort((a, b) => b.v - a.v);
  if (!rows.length) return `<div class="empty">Nothing here yet</div>`;
  const total = rows.reduce((a, r) => a + r.v, 0), max = rows[0].v;
  const bar = (id: string, v: number, child: boolean, label = ''): string => {
    const c = rep.get(id), col = safeColor(c?.color);
    const sub = !child && !byCategory && kidKeys.has(id) ? [id, ...kidKeys.get(id)!].filter(k => (T.byCat.get(k)?.[kind] || 0) > 0) : [];
    const open = ui.expanded.has(id);
    return `<div class="cbar ${child ? 'child' : ''}" tabindex="0" role="button" data-action="cat-drill" data-id="${esc(id)}" ${child || byCategory ? 'data-exact="1"' : ''}>
      <span class="ico" style="background:color-mix(in srgb, ${col} 20%, transparent)">${esc(c?.icon || '❔')}</span>
      <span class="nm">${esc(label || c?.name || 'Uncategorized')}${sub.length > 1 ? `<button class="expand" data-action="cat-expand" data-id="${esc(id)}" aria-expanded="${open}" aria-label="${open ? 'Hide' : 'Show'} sub-categories">${open ? '▾' : '▸'} ${sub.length}</button>` : ''}</span>
      <span class="v num">${money(v, cur)}<span class="pct">${Math.round((v / total) * 100)}%</span></span>
      <span class="track"><span class="fill" style="width:${((v / max) * 100).toFixed(1)}%;background:${col}"></span></span></div>`
      + (open && sub.length > 1 ? sub.map(k => ({ k, v: T.byCat.get(k)![kind] })).sort((a, b) => b.v - a.v)
        .map(({ k, v }) => bar(k, v, true, k === id ? `${c?.name} (other)` : '')).join('') : '');
  };
  return rows.slice(0, limit).map(r => bar(r.id, r.v, false)).join('')
    + (rows.length > limit ? `<div class="small muted" style="padding:8px 4px">+ ${rows.length - limit} more groups</div>` : '');
}
// On Reports a bar narrows the report to that category (same period); elsewhere it opens its transactions.
onClick('cat-drill', el => {
  if (route() === 'reports') {
    Object.assign(ui.report, { category: el.dataset.id!, exactCat: !!el.dataset.exact });
    render();
    scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  showTxRange(monthStart(ui.month), monthEnd(ui.month), { category: el.dataset.id!, exactCat: !!el.dataset.exact });
});
onClick('cat-expand', (el, e) => {
  e.stopPropagation();
  const id = el.dataset.id!;
  if (ui.expanded.has(id)) ui.expanded.delete(id); else ui.expanded.add(id);
  render();
});

/** Budgets with progress bars for month m, worst first. */
export function budgetRows(m: string, limit = Infinity) {
  const { acc, accounts } = data(), rows = budgetStatus(m);
  if (!rows.length) return `<div class="empty">No budgets yet</div>`;
  const dayFrac = monthFrac(m);
  return rows.slice(0, limit).map(({ b, c, spent, cur, p }) => {
    const [tone, em, text] = p > 1 ? ['critical', '⛔', `Over by ${money(spent - b.amount, cur)}`]
      : p > Math.max(0.8, dayFrac) ? ['warning', '⚠️', `${money(b.amount - spent, cur)} left`]
      : ['good', '✓', `${money(b.amount - spent, cur)} left`];
    return `<div class="budget row" style="display:block;cursor:pointer" data-action="edit-budget" data-id="${esc(b.id)}">
      <div style="display:flex;gap:8px;align-items:center"><span>${esc(c.icon)}</span><span class="name grow">${esc(c.name)}${accounts.length > 1 ? ` <span class="badge">${esc(acc.get(c.account_id || '')?.name || '')}</span>` : ''}</span><span class="num small"><b>${money(spent, cur)}</b> <span class="muted">/ ${money(b.amount, cur)}</span></span></div>
      <div class="track"><div class="fill ${tone}" style="width:${Math.min(100, p * 100).toFixed(1)}%"></div></div>
      <span class="status-label muted">${em} ${text} · ${Math.round(p * 100)}%</span></div>`;
  }).join('');
}

/** One slice of a donut, biggest first. attrs makes the slice and its legend row act like a link. */
export interface DonutSlice { v: number; name: string; icon?: string; color: string; attrs?: string }

/** A donut with a legend; the total and `note` sit in the middle. Hover tips come from mountDonuts. */
export function donut(rows: DonutSlice[], cur: string, label: string, note: string) {
  const total = rows.reduce((a, r) => a + r.v, 0);
  if (!rows.length || total <= 0) return `<div class="empty">Nothing here yet</div>`;
  const R = 92, r = 58, C = 100, pct = (v: number) => (v / total) * 100;
  const pt = (a: number, rad: number) => `${(C + rad * Math.sin(a)).toFixed(2)},${(C - rad * Math.cos(a)).toFixed(2)}`;
  const tip = (x: DonutSlice) => `data-name="${esc(x.name)}" data-value="${esc(money(x.v, cur))}" data-pct="${pct(x.v).toFixed(1)}%" data-color="${esc(x.color)}"`;
  let a = 0;
  const slices = rows.map(x => {
    const sweep = (x.v / total) * Math.PI * 2;
    // a single slice is a whole ring: two half arcs
    const d = rows.length === 1
      ? `M${pt(0, R)}A${R},${R} 0 1 1 ${pt(Math.PI, R)}A${R},${R} 0 1 1 ${pt(0, R)}M${pt(0, r)}A${r},${r} 0 1 0 ${pt(Math.PI, r)}A${r},${r} 0 1 0 ${pt(0, r)}Z`
      : `M${pt(a, R)}A${R},${R} 0 ${sweep > Math.PI ? 1 : 0} 1 ${pt(a + sweep, R)}L${pt(a + sweep, r)}A${r},${r} 0 ${sweep > Math.PI ? 1 : 0} 0 ${pt(a, r)}Z`;
    a += sweep;
    return `<path d="${d}" fill="${esc(x.color)}" fill-rule="evenodd" class="slice ${x.attrs ? 'link' : ''}" ${x.attrs || ''} ${tip(x)}><title>${esc(x.name)}: ${esc(money(x.v, cur))} (${pct(x.v).toFixed(1)}%)</title></path>`;
  }).join('');
  const legend = rows.map(x => `<div class="dl-row ${x.attrs ? 'link' : ''}" ${x.attrs || ''}><i style="background:${esc(x.color)}"></i><span class="dl-name">${x.icon ? esc(x.icon) + ' ' : ''}${esc(x.name)}</span><span class="num">${money(x.v, cur)}</span><span class="pct">${Math.round(pct(x.v))}%</span></div>`).join('');
  return `<div class="donut"><div class="donut-fig"><svg viewBox="0 0 200 200" role="img" aria-label="${esc(label)}">${slices}</svg>
    <div class="donut-mid"><b class="num">${money(total, cur, { noCents: true })}</b><span>${esc(note)}</span></div></div>
    <div class="donut-legend">${legend}</div></div>`;
}

/**
 * The same breakdown as a donut with a legend: the biggest groups (or categories) get a slice each in
 * their category colour, the rest fold into "Other". Slices and legend rows open the category like a bar.
 */
export function catDonut(T: Totals, kind: 'inc' | 'exp', cur: string, byCategory = false) {
  const { rep } = data(), MAX = 7;
  const all = [...(byCategory ? T.byCat : T.byGroup).entries()].map(([id, v]) => ({ id, v: v[kind] })).filter(r => r.v > 0).sort((a, b) => b.v - a.v);
  if (!all.length) return `<div class="empty">Nothing here yet</div>`;
  const rows: DonutSlice[] = all.slice(0, all.length > MAX + 1 ? MAX : MAX + 1).map(r => {
    const c = rep.get(r.id);
    return { v: r.v, name: c?.name || 'Uncategorized', icon: c?.icon || '❔', color: safeColor(c?.color), attrs: `data-action="cat-drill" data-id="${esc(r.id)}" ${byCategory ? 'data-exact="1"' : ''} tabindex="0" role="button"` };
  });
  if (all.length > rows.length) {
    const rest = all.slice(rows.length);
    rows.push({ v: rest.reduce((a, r) => a + r.v, 0), name: `Other (${rest.length})`, icon: '⋯', color: 'var(--axis)' });
  }
  const note = `${all.length} ${byCategory ? 'categor' + (all.length === 1 ? 'y' : 'ies') : 'group' + (all.length === 1 ? '' : 's')}`;
  return donut(rows, cur, `${kind === 'exp' ? 'Expense' : 'Income'} by ${byCategory ? 'category' : 'group'}`, note);
}

/** Hover and focus tooltips for the donuts under root. */
export function mountDonuts(root: ParentNode) {
  root.querySelectorAll<SVGPathElement>('.donut .slice').forEach(p => {
    const show = (x: number, y: number) => showTip(x, y, p.dataset.name!, [{ color: p.dataset.color, value: p.dataset.value!, label: p.dataset.pct! }]);
    p.addEventListener('pointermove', e => show(e.clientX, e.clientY));
    p.addEventListener('pointerleave', hideTip);
    p.addEventListener('focus', () => { const b = p.getBoundingClientRect(); show(b.left + b.width / 2, b.top + b.height / 2); });
    p.addEventListener('blur', hideTip);
  });
}
