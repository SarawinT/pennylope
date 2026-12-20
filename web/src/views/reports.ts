// Reports: totals for a period, the trend chart, spending and income by group, and balance over time.
import { dateField } from '../components/date-field.ts';
import { onChange, onClick } from '../app/actions.ts';
import { mountSticky, stickyMark } from '../components/sticky.ts';
import { defineView, render } from '../app/router.ts';
import { barChart, lineChart } from '../components/charts.ts';
import { catBars, catDonut, keyOptions, mountDonuts, scopePicker, stat } from '../components/fragments.ts';
import { phoneSync } from '../components/sync-indicator.ts';
import { data, idsFor, inAcc } from '../data/derived.ts';
import { totals } from '../data/totals.ts';
import { addDays, addMonths, dayLabel, monthLabel } from '../lib/dates.ts';
import { $, esc } from '../lib/dom.ts';
import { money, short } from '../lib/money.ts';
import { monthEnd, monthOf, monthsBetween, monthStart } from '../state/month.ts';
import { reportRange } from '../state/ranges.ts';
import { currency, scope } from '../state/scope.ts';
import { showTxRange, ui, type ReportMode, type ReportPreset } from '../state/ui.ts';
import { scene } from '../penny/penny.ts';
import { portfolioHtml, portfolioMount } from './portfolio.ts';
import { exportButtons, noteCats, statementHtml, statementMount, statementRange, statementTools } from './statement.ts';

// Explore any range, or step through week, month and year statements; the choice is kept across restarts.
const MODE_KEY = 'reportMode';
const MODES: [ReportMode, string][] = [['explore', 'Explore'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']];
ui.report.mode = (MODES.find(([m]) => m === localStorage.getItem(MODE_KEY))?.[0]) || 'explore';
const modeSeg = () => `<div class="seg" role="group" aria-label="Report">${MODES.map(([m, l]) => `<button data-action="report-mode" data-mode="${m}" class="${ui.report.mode === m ? 'on' : ''}" aria-pressed="${ui.report.mode === m}">${l}</button>`).join('')}</div>`;
const catPicker = () => `<select class="input" data-action="report-cat" data-clearable aria-label="Category"><option value="">All categories</option>${keyOptions(ui.report.category, scope())}</select>`;

/** The scoped account when it's a stock account: Reports then shows its portfolio. */
const stockScope = () => { const sc = scope(); return sc && data().acc.get(sc)?.type === 'stock' ? sc : ''; };

const PRESETS: [ReportPreset, string][] = [['this-month', 'This month'], ['last-month', 'Last month'], ['3-months', '3 months'], ['12-months', '12 months'], ['this-year', 'This year'], ['last-year', 'Last year'], ['all', 'All time'], ['custom', 'Custom']];
const SERIES = (inc: number[], exp: number[]) => [{ name: 'Income', color: 'var(--series-1)', values: inc }, { name: 'Expense', color: 'var(--series-2)', values: exp }];
// How each breakdown card shows itself: bars, a circle (donut) or, for expense, a table. Kept across restarts.
type CatView = 'bars' | 'pie' | 'table';
const VIEW_KEY = 'reportCatView';
const views = (): Record<'exp' | 'inc', CatView> => {
  try { return { exp: 'bars', inc: 'bars', ...JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') }; } catch { return { exp: 'bars', inc: 'bars' }; }
};
function viewSwitch(kind: 'exp' | 'inc', on: CatView) {
  const opts: [CatView, string][] = [['bars', 'Bars'], ['pie', 'Circle'], ...(kind === 'exp' ? [['table', 'Table'] as [CatView, string]] : [])];
  return `<div class="seg seg-sm" role="group" aria-label="View">${opts.map(([v, l]) => `<button data-action="cat-view" data-kind="${kind}" data-view="${v}" class="${on === v ? 'on' : ''}" aria-pressed="${on === v}">${l}</button>`).join('')}</div>`;
}

/** The category the report is narrowed to, with buttons for its transactions and to clear it. */
function filterChip() {
  const r = ui.report;
  if (!reportCats()) return '';
  const { rep, kidKeys } = data(), c = rep.get(r.category), only = r.exactCat && kidKeys.has(r.category);
  return `<div class="report-filter"><span class="ico">${esc(c?.icon || '🏷️')}</span><span class="grow"><b>${esc(c?.name || r.category)}</b>${only ? ' <span class="muted small">without its sub-categories</span>' : ''}</span>
      <button class="btn small" data-action="report-cat-tx">Transactions</button><button class="btn icon small" data-action="report-cat-clear" aria-label="Show all categories" title="Show all categories"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>`;
}

/** The category ids the report is narrowed to, or null for all. Drops a filter the scoped account doesn't have. */
function reportCats() {
  const r = ui.report;
  if (!r.category) return null;
  const ids = idsFor(r.category, r.exactCat), sc = scope();
  if (!data().categories.some(c => ids.has(c.id) && (!sc || inAcc(c, sc)))) { r.category = ''; r.exactCat = false; return null; }
  return ids;
}
// date-only strings parse as UTC midnight, so these day counts are exact
const days = (a: string | Date, b: string | Date) => Math.round((new Date(b).getTime() - new Date(a).getTime()) / 864e5);

defineView('reports', {
  html() {
    const port = stockScope();
    if (port) return `<div class="page-head">${scene('reports', 56)}<h1>Portfolio</h1>${phoneSync()}${scopePicker()}</div>${portfolioHtml(port)}`;
    const r = ui.report;
    if (r.mode !== 'explore') {
      const cats = reportCats();
      noteCats(cats);
      return `<div class="page-head">${scene('reports', 56)}<h1>Reports</h1>${phoneSync()}${scopePicker()}</div>
      ${stickyMark}<div class="toolbar st-toolbar sticky-bar">${modeSeg()}${statementTools(r.mode)}${catPicker()}${exportButtons()}</div>
      ${filterChip()}
      ${statementHtml(r.mode, cats)}`;
    }
    const [from, to] = reportRange(), cur = currency(), cats = reportCats(), T = totals(from, to, cur, cats);
    const months = monthsBetween(from, to).length;
    const span = Math.max(1, days(from, to) + 1);
    const effDays = Math.min(span, Math.max(1, days(from, new Date(Math.min(new Date(to).getTime(), Date.now()))) + 1));
    const { rep, kidKeys } = data();
    const tableRows = [...T.byCat.entries()].filter(([, v]) => v.exp > 0).sort((a, b) => b[1].exp - a[1].exp);
    const groupName = (k: string) => { for (const [g, ks] of kidKeys) if (ks.has(k)) return rep.get(g)?.name || ''; return ''; };
    const c = cats ? rep.get(r.category) : null;
    // narrowed to one category: show only the side it has, with its sub-categories already open
    const showExp = !cats || T.exp > 0 || !T.inc, showInc = !cats || T.inc > 0;
    const v = views(), byCat = !!cats;
    const table = `<table class="data" id="exp-table"><thead><tr><th>Category</th><th>Group</th><th class="r">Count</th><th class="r">Total</th><th class="r">Share</th></tr></thead><tbody>
        ${tableRows.map(([k, s]) => `<tr><td>${esc((rep.get(k)?.icon || '') + ' ' + (rep.get(k)?.name || 'Uncategorized'))}</td><td class="muted">${esc(groupName(k))}</td><td class="r">${s.n}</td><td class="r">${money(s.exp, cur)}</td><td class="r">${T.exp ? ((s.exp / T.exp) * 100).toFixed(1) : 0}%</td></tr>`).join('')}</tbody></table>`;
    const body = (kind: 'exp' | 'inc') => v[kind] === 'pie' ? catDonut(T, kind, cur, byCat) : v[kind] === 'table' && kind === 'exp' ? table : catBars(T, kind, cur, Infinity, byCat);
    // one category: its total, its share of all spending (or income), per day and per transaction
    const catStats = () => {
      const inc = T.inc > T.exp, sum = inc ? T.inc : T.exp, all = totals(from, to, cur), whole = inc ? all.inc : all.exp;
      return stat(inc ? 'Received' : 'Spent', money(sum, cur), '', inc ? 'inc' : 'exp', inc ? '📥' : '📤', inc ? 't-inc' : 't-exp')
        + stat(`Share of ${inc ? 'income' : 'spending'}`, whole ? `${((sum / whole) * 100).toFixed(1)}%` : '–', `of ${money(whole, cur)}`, '', '🥧', 't-acc')
        + stat('Per day', money(Math.round(sum / effDays), cur), `over ${effDays} day${effDays === 1 ? '' : 's'}`, '', '📅', 't-acc')
        + stat('Transactions', String(T.n), T.n ? `${money(Math.round(sum / T.n), cur)} on average` : '', '', '🧾', 't-acc');
    };
    return `<div class="page-head">${scene('reports', 56)}<h1>Reports</h1>${phoneSync()}${scopePicker()}</div>
    ${stickyMark}<div class="toolbar sticky-bar">${modeSeg()}<select class="input" data-action="report-preset" aria-label="Period">${PRESETS.map(([k, l]) => `<option value="${k}" ${r.preset === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${catPicker()}
      ${r.preset === 'custom' ? dateField(from, 'data-action="report-date" data-key="from" aria-label="From"') + dateField(to, 'data-action="report-date" data-key="to" aria-label="To"') : `<span class="muted small">${esc(from)} → ${esc(to)}</span>`}</div>
    ${filterChip()}
    <div class="grid cols-4" style="margin-bottom:16px">
      ${cats ? catStats() : `${stat('Income', money(T.inc, cur), '', 'inc', '📥', 't-inc')}${stat('Expense', money(T.exp, cur), '', 'exp', '📤', 't-exp')}
      ${stat('Net', money(T.net, cur, { sign: true }), T.inc ? `Saved ${Math.round((T.net / T.inc) * 100)}% of income` : '', T.net >= 0 ? 'inc' : 'exp', '🏦', T.net >= 0 ? 't-acc' : 't-exp')}
      ${stat('Avg spend / day', money(Math.round(T.exp / effDays), cur), `${T.n} transactions`, '', '📅', 't-acc')}`}
    </div>
    <div class="grid cols-2">
      <div class="card span-2"><h2 id="trend-title"><span class="h-em">📈</span>${cats ? `${esc(c?.name || '')}${months > 1 ? ' per month' : ''}` : 'Income vs expense'}</h2>
        <div class="legend"><span><i style="background:var(--series-1)"></i>Income</span><span><i style="background:var(--series-2)"></i>Expense</span></div>
        <div class="chart" id="c-trend"></div></div>
      ${showExp ? `<div class="card ${showInc ? '' : 'span-2'}"><h2><span class="h-em">📤</span>Expense by ${cats ? 'category' : 'group'}<span class="spacer"></span>${viewSwitch('exp', v.exp)}</h2>${body('exp')}</div>` : ''}
      ${showInc ? `<div class="card ${showExp ? '' : 'span-2'}"><h2><span class="h-em">📥</span>Income by ${cats ? 'category' : 'group'}<span class="spacer"></span>${viewSwitch('inc', v.inc)}</h2>${body('inc')}</div>` : ''}
      ${cats ? '' : `<div class="card span-2"><h2><span class="h-em">💹</span>Balance over time <span class="muted small" style="font-weight:500">· all ${esc(cur)} accounts, month end</span></h2><div class="chart" id="c-bal"></div></div>`}
    </div>`;
  },
  mount(root) {
    const port = stockScope();
    if (port) { portfolioMount(root, port); return; }
    mountSticky(root);
    if (ui.report.mode !== 'explore') { statementMount(root, ui.report.mode, reportCats()); return; }
    const [from, to] = reportRange(), cur = currency(), months = monthsBetween(from, to), cats = reportCats();
    const format = (v: number) => money(v, cur), axis = (v: number) => short(v / 100);
    mountDonuts(root);
    if (months.length >= 2) {
      const ts = months.map(m => totals(monthStart(m), monthEnd(m), cur, cats));
      ui.cleanup.push(barChart($('#c-trend', root), {
        title: 'Income and expense per month', labels: months.map(m => monthLabel(m, true)), tipTitles: months.map(m => monthLabel(m)),
        series: SERIES(ts.map(t => t.inc), ts.map(t => t.exp)), format, short: axis,
        // a month's bars: its transactions (in the chosen category, if any)
        onClick: i => showTxRange(monthStart(months[i]), monthEnd(months[i]), { category: ui.report.category, exactCat: ui.report.exactCat }),
      }));
    } else {
      // a single month: per-day bars
      const list: string[] = [];
      for (let d = from; d <= to; d = addDays(d, 1)) list.push(d);
      const ts = list.map(d => totals(d, d, cur, cats));
      $('#trend-title', root).lastChild!.textContent += ' per day';
      ui.cleanup.push(barChart($('#c-trend', root), {
        labels: list.map(d => String(+d.slice(8))), tipTitles: list.map(dayLabel),
        series: SERIES(ts.map(t => t.inc), ts.map(t => t.exp)), format, short: axis,
      }));
    }
    if (cats) return; // no balance chart for a single category
    // cumulative balance at each month end (all transactions, including excluded ones)
    const accs = new Set(data().accounts.filter(a => (scope() ? a.id === scope() : a.currency === cur)).map(a => a.id));
    const txAsc = data().txs.filter(t => accs.has(t.account_id)).reverse();
    const bm = months.length >= 2 ? months : monthsBetween(monthStart(addMonths(monthOf(from), -11)), to);
    let i = 0, run = 0;
    const values: number[] = [];
    for (const m of bm) { const end = monthEnd(m); while (i < txAsc.length && txAsc[i].date <= end) run += txAsc[i++].amount; values.push(run); }
    ui.cleanup.push(lineChart($('#c-bal', root), {
      title: 'Balance over time', labels: bm.map(m => monthLabel(m, true)), tipTitles: bm.map(m => monthLabel(m)), values, name: 'Balance',
      color: 'var(--series-1)', format, short: axis,
    }));
  },
});

onChange('report-preset', el => {
  const [f, t] = reportRange();
  ui.report.preset = el.value as ReportPreset;
  if (el.value === 'custom') { ui.report.from = f; ui.report.to = t; } // start from the period on screen
  render();
});
onChange('report-cat', el => { Object.assign(ui.report, { category: el.value, exactCat: false }); render(); });
onClick('report-cat-clear', () => { Object.assign(ui.report, { category: '', exactCat: false }); render(); });
onClick('report-mode', el => { ui.report.mode = el.dataset.mode as ReportMode; localStorage.setItem(MODE_KEY, ui.report.mode); render(); });
// the period on screen: the explore range, or the statement's (up to today while it runs)
onClick('report-cat-tx', () => { const [f, t] = ui.report.mode === 'explore' ? reportRange() : statementRange(); showTxRange(f, t, { category: ui.report.category, exactCat: ui.report.exactCat }); });
onChange<HTMLInputElement>('report-date', el => { ui.report[el.dataset.key as 'from' | 'to'] = el.value; render(); });
onClick('cat-view', el => {
  localStorage.setItem(VIEW_KEY, JSON.stringify({ ...views(), [el.dataset.kind!]: el.dataset.view }));
  render();
});
