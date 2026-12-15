// Reports → Week / Month / Year: a statement for one period, compared with an earlier one. Penny's take, the totals
// with their change, cash flow, the balance walk, a heatmap (year), calendar (month) or pace (month, week), what changed most,
// every category side by side, budgets, the largest transactions and the period's records.
import { onChange, onClick } from '../app/actions.ts';
import { render } from '../app/router.ts';
import { barChart, lineChart, sparkline, waterfallChart, type WaterfallStep } from '../components/charts.ts';
import { budgetRows, txRow } from '../components/fragments.ts';
import { periodName, statement, statementPeriod, type Statement } from '../data/report.ts';
import { data } from '../data/derived.ts';
import { budgetStatus, spentFor } from '../data/totals.ts';
import { addDays, dayLabel, monthLabel, parseDay, shortDate, today, weekdayDate } from '../lib/dates.ts';
import { $, esc, safeColor } from '../lib/dom.ts';
import { money, short } from '../lib/money.ts';
import { change, csv, largest, movers, savingsRate, spanOf, stepPeriod, topNote, type Mode, type Sums } from '../lib/report.ts';
import { reportBrief } from '../penny/report-summary.ts';
import { monthOf, startDay, thisMonth, weekStart } from '../state/month.ts';
import { scope } from '../state/scope.ts';
import { showTxRange, ui } from '../state/ui.ts';

type Kind = 'inc' | 'exp';

// ---- small pieces ---------------------------------------------------------------------------

const cash = (v: number, cur: string) => money(v, cur, { noCents: true });
const pctText = (p: number | null) => (p === null ? '' : `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(Math.round(p * 100))}%`);
/** "the week before" → "The week before", for headings and legends. */
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const name = (k: string) => data().rep.get(k)?.name || (k ? k : 'Uncategorized');
const iconOf = (k: string) => data().rep.get(k)?.icon || '❔';
const colorOf = (k: string) => safeColor(data().rep.get(k)?.color);

/** ▲ 5% / ▼ 12%, coloured by whether the change is good news (more income, less spending). */
function delta(now: number, before: number, goodUp: boolean, unit: 'pct' | 'pts' = 'pct') {
  if (unit === 'pts') {
    const d = Math.round((now - before) * 100);
    if (!d) return '<span class="delta flat">± 0 pts</span>';
    return `<span class="delta ${(d > 0) === goodUp ? 'good' : 'bad'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)} pts</span>`;
  }
  const p = change(now, before);
  if (p === null) return '';
  if (Math.abs(p) < 0.005) return '<span class="delta flat">± 0%</span>';
  return `<span class="delta ${(p > 0) === goodUp ? 'good' : 'bad'}">${p > 0 ? '▲' : '▼'} ${Math.abs(Math.round(p * 100))}%</span>`;
}

function kpi(label: string, em: string, tone: string, value: string, cls: string, sub: string, spark: string) {
  return `<div class="card stat kpi ${tone}"><div class="label"><span class="em">${em}</span>${esc(label)}</div><div class="value ${cls}">${value}</div><div class="sub">${sub}</div>${spark}</div>`;
}

const kindSeg = (on: Kind) => `<div class="seg seg-sm" role="group" aria-label="Show">${(['exp', 'inc'] as Kind[]).map(k => `<button data-action="st-kind" data-kind="${k}" class="${on === k ? 'on' : ''}" aria-pressed="${on === k}">${k === 'exp' ? 'Expense' : 'Income'}</button>`).join('')}</div>`;

/** The rows a breakdown lists: groups (or, narrowed to categories, categories), biggest first now, then compared. */
function keysOf(s: Statement, kind: Kind) {
  const now = s.byCat ? s.sums.byCat : s.sums.byGroup, before = s.byCat ? s.cmp.byCat : s.cmp.byGroup;
  return [...new Set([...now.keys(), ...before.keys()])].filter(k => (now.get(k)?.[kind] || 0) > 0 || (before.get(k)?.[kind] || 0) > 0)
    .sort((a, b) => (now.get(b)?.[kind] || 0) - (now.get(a)?.[kind] || 0) || (before.get(b)?.[kind] || 0) - (before.get(a)?.[kind] || 0));
}
/** A group's sub-category keys that have amounts (its own key first, as "(other)"). */
function subKeys(s: Statement, g: string, kind: Kind) {
  if (s.byCat) return [];
  const ks = data().kidKeys.get(g);
  if (!ks) return [];
  return [g, ...ks].filter(k => (s.sums.byCat.get(k)?.[kind] || 0) > 0 || (s.cmp.byCat.get(k)?.[kind] || 0) > 0);
}
const expandBtn = (g: string, n: number) => {
  const open = ui.expanded.has(g);
  return `<button class="expand" data-action="cat-expand" data-id="${esc(g)}" aria-expanded="${open}" aria-label="${open ? 'Hide' : 'Show'} sub-categories">${open ? '▾' : '▸'} ${n}</button>`;
};
const catCell = (k: string, child: boolean, label = '') => `<span class="st-cat ${child ? 'child' : ''}"><span class="ico" style="background:color-mix(in srgb, ${colorOf(k)} 20%, transparent)">${esc(iconOf(k))}</span><span class="nm">${esc(label || name(k))}</span></span>`;

// ---- sections -------------------------------------------------------------------------------

function kpis(s: Statement) {
  const { sums: a, cmp: b, cur, mode } = s, rate = savingsRate(a), rateB = savingsRate(b), has = s.cmpPeriods.length > 0;
  const vs = has ? ` <span class="muted">vs ${esc(s.cmpLabel)}</span>` : '';
  const t = s.trend, spark = (f: (x: Sums & { net: number }) => number, color: string, label: string) => sparkline(t.map(f), color, label);
  const trendName = mode === 'week' ? 'last 12 weeks' : mode === 'month' ? 'last 12 months' : 'month by month';
  const months = mode === 'year' ? Math.max(1, s.trend.length) : 1, perDay = Math.max(1, s.days ?? (Math.round((parseDay(s.span.to).getTime() - parseDay(s.span.from).getTime()) / 864e5) + 1));
  if (s.byCat) {
    const kind: Kind = a.inc > a.exp ? 'inc' : 'exp', v = a[kind];
    return `<div class="grid cols-4 st-kpis">
      ${kpi(kind === 'inc' ? 'Received' : 'Spent', kind === 'inc' ? '📥' : '📤', kind === 'inc' ? 't-inc' : 't-exp', money(v, cur), kind, (has ? delta(v, b[kind], kind === 'inc') : '') + vs, spark(x => x[kind], kind === 'inc' ? 'var(--series-1)' : 'var(--series-2)', `${kind === 'inc' ? 'Income' : 'Spending'}, ${trendName}`))}
      ${kpi(has ? cap(s.cmpLabel) : 'Compared', '⚖️', 't-acc', has ? money(b[kind], cur) : '–', '', has ? `${money(v - b[kind], cur, { sign: true })} difference` : '', '')}
      ${kpi(mode === 'year' ? 'Per month' : 'Per day', '📅', 't-acc', money(Math.round(v / (mode === 'year' ? months : perDay)), cur), '', mode === 'year' ? `over ${months} month${months === 1 ? '' : 's'}` : `over ${perDay} day${perDay === 1 ? '' : 's'}`, '')}
      ${kpi('Transactions', '🧾', 't-acc', String(a.n), '', a.n ? `${money(Math.round(v / a.n), cur)} on average` : '', '')}
    </div>`;
  }
  return `<div class="grid cols-5 st-kpis">
    ${kpi('Income', '📥', 't-inc', money(a.inc, cur), 'inc', (has ? delta(a.inc, b.inc, true) : '') + vs, spark(x => x.inc, 'var(--series-1)', `Income, ${trendName}`))}
    ${kpi('Expense', '📤', 't-exp', money(a.exp, cur), 'exp', (has ? delta(a.exp, b.exp, false) : '') + vs, spark(x => x.exp, 'var(--series-2)', `Spending, ${trendName}`))}
    ${kpi('Net', '🏦', a.net >= 0 ? 't-acc' : 't-exp', money(a.net, cur, { sign: true }), a.net >= 0 ? 'inc' : 'exp', has ? `${money(a.net - b.net, cur, { sign: true })}${vs}` : '', spark(x => x.net, 'var(--accent)', `Net, ${trendName}`))}
    ${kpi('Savings rate', '🐷', 't-acc', rate === null ? '–' : `${Math.round(rate * 100)}%`, rate !== null && rate < 0 ? 'exp' : '', rate !== null && rateB !== null && has ? delta(rate, rateB, true, 'pts') + vs : 'of income kept', spark(x => savingsRate(x) ?? 0, 'var(--accent)', `Savings rate, ${trendName}`))}
    ${kpi(mode === 'year' ? 'Spent / month' : 'Spent / day', '📅', 't-acc', money(Math.round(a.exp / (mode === 'year' ? months : perDay)), cur), '', `${a.n} transactions`, '')}
  </div>`;
}

function cashFlowCard(s: Statement) {
  const per = s.mode === 'year' ? 'per month' : 'per day';
  return `<div class="card span-2"><h2><span class="h-em">📊</span>Cash flow <span class="muted small" style="font-weight:500">· ${per}</span></h2>
    <div class="legend"><span><i style="background:var(--series-1)"></i>Income</span><span><i style="background:var(--series-2)"></i>Expense</span>${s.mode === 'year' && !s.byCat ? '<span><i style="background:var(--accent);height:3px"></i>Net</span>' : ''}${s.mode !== 'month' && s.cmpPeriods.length ? `<span><i class="ghost-key"></i>${esc(cap(s.cmpLabel))}</span>` : ''}</div>
    <div class="chart" id="st-flow"></div></div>`;
}

/** Month or week: spending added up day by day, against the compared one(s). */
function paceCard(s: Statement) {
  return `<div class="card"><h2><span class="h-em">🏃</span>Spending pace</h2>
    <div class="legend"><span><i style="background:var(--series-2);height:3px"></i>${esc(periodName(s.mode, s.period, true))}</span>${s.cmpPeriods.length ? `<span><i class="ghost-key"></i>${esc(cap(s.cmpLabel))}</span>` : ''}</div>
    <div class="chart" id="st-pace"></div>
    ${s.cmpPeriods.length ? `<p class="muted small" style="margin:8px 0 0">${(() => { const i = s.days ? s.days - 1 : s.buckets.length - 1, now = cumulative(s.exp)[i] ?? 0, then = cumulative(s.ghostExp)[i] ?? 0, p = change(now, then);
      return p === null ? '' : `${esc(s.days ? `Day ${s.days}: ` : '')}${esc(cash(now, s.cur))} against ${esc(cash(then, s.cur))}, ${Math.abs(p) < 0.03 ? 'about the same' : `${Math.abs(Math.round(p * 100))}% ${p > 0 ? 'more' : 'less'}`}.`; })()}</p>` : ''}</div>`;
}
const cumulative = (xs: number[]) => { let t = 0; return xs.map(v => (t += v)); };

function walkCard(s: Statement) {
  if (s.byCat) return '';
  return `<div class="card span-2"><h2><span class="h-em">🌊</span>Where the money went <span class="muted small hide-narrow" style="font-weight:500">· balance ${esc(shortDate(s.now.from))} → ${esc(shortDate(s.now.to))}</span></h2><div class="chart" id="st-walk"></div></div>`;
}

/** Start balance, income, the biggest spending groups and the rest, transfers and other moves, end balance. */
function walkSteps(s: Statement): WaterfallStep[] {
  const { walk: w, sums } = s, steps: WaterfallStep[] = [{ label: 'Start', brief: 'Start', tip: `Balance on ${shortDate(addDays(s.now.from, -1))}`, value: w.start, kind: 'total' }];
  if (w.inc) steps.push({ label: 'Income', brief: 'In', tip: 'Income', value: w.inc, kind: 'up' });
  const groups = [...sums.byGroup.entries()].filter(([, v]) => v.exp > 0).sort((a, b) => b[1].exp - a[1].exp), top = groups.slice(0, 4);
  for (const [k, v] of top) steps.push({ label: iconOf(k) + ' ' + name(k).slice(0, 9), brief: iconOf(k), tip: name(k), value: -v.exp, kind: 'down' });
  const rest = w.exp - top.reduce((t, [, v]) => t + v.exp, 0);
  if (rest > 0) steps.push({ label: `${groups.length - top.length} more`, brief: `+${groups.length - top.length}`, tip: `Other spending (${groups.length - top.length} groups)`, value: -rest, kind: 'down' });
  if (w.other) steps.push({ label: '⇄ Other', brief: '⇄', tip: 'Transfers and rows left out of reports', value: w.other, kind: w.other > 0 ? 'up' : 'down' });
  steps.push({ label: 'End', brief: 'End', tip: `Balance on ${shortDate(s.now.to)}${s.days ? ' (today)' : ''}`, value: w.end, kind: 'total' });
  return steps;
}

function moversCard(s: Statement, kind: Kind) {
  if (!s.cmpPeriods.length) return `<div class="card"><h2><span class="h-em">🔀</span>What changed</h2><div class="empty">Nothing earlier to compare with</div></div>`;
  const m = movers(s.byCat ? s.sums.byCat : s.sums.byGroup, s.byCat ? s.cmp.byCat : s.cmp.byGroup, kind, 4), cur = s.cur;
  const max = Math.max(1, ...[...m.up, ...m.down].map(x => Math.abs(x.delta)));
  const good = (d: number) => (d > 0) === (kind === 'inc');
  const row = (x: typeof m.up[number]) => `<div class="mover" role="button" tabindex="0" data-action="cat-drill" data-id="${esc(x.key)}" ${s.byCat ? 'data-exact="1"' : ''} title="${esc(name(x.key))}: ${esc(cash(x.now, cur))} against ${esc(cash(x.before, cur))}">
    ${catCell(x.key, false)}
    <span class="mv-bar"><span class="${good(x.delta) ? 'good' : 'bad'}" style="width:${((Math.abs(x.delta) / max) * 100).toFixed(1)}%"></span></span>
    <span class="num mv-v ${good(x.delta) ? 'good' : 'bad'}">${money(x.delta, cur, { sign: true, noCents: true })}<span class="pct">${x.pct === null ? 'new' : pctText(x.pct)}</span></span></div>`;
  const list = (xs: typeof m.up, title: string) => xs.length ? `<div class="mv-head small muted">${title}</div>${xs.map(row).join('')}` : '';
  const body = list(m.up, kind === 'exp' ? 'Spent more on' : 'Earned more from') + list(m.down, kind === 'exp' ? 'Spent less on' : 'Earned less from');
  return `<div class="card"><h2><span class="h-em">🔀</span>What changed <span class="muted small" style="font-weight:500">· vs ${esc(s.cmpLabel)}</span></h2>${body || '<div class="empty">About the same as before</div>'}</div>`;
}

// heatmap: a row per group (or category), a column per month, the year's total, average and change
function heatmapCard(s: Statement, kind: Kind) {
  const keys = keysOf(s, kind), cur = s.cur;
  if (!keys.length) return `<div class="card span-2"><h2><span class="h-em">🗓</span>Month by month</h2><div class="empty">Nothing here yet</div></div>`;
  const months = s.buckets.length, map = (i: number) => (s.byCat ? s.monthSums[i].byCat : s.monthSums[i].byGroup);
  const val = (k: string, i: number, child: boolean) => ((child ? s.monthSums[i].byCat : map(i)).get(k)?.[kind] || 0);
  let max = 1;
  for (const k of keys) for (let i = 0; i < months; i++) max = Math.max(max, val(k, i, false));
  const hue = kind === 'exp' ? 'var(--series-2)' : 'var(--series-1)', elapsed = s.trend.length || 1;
  const monthNames = s.buckets.map((_, i) => monthLabel(`${s.period}-${String(i + 1).padStart(2, '0')}`, true).split(' ')[0]);
  const row = (k: string, child: boolean, label = '', sub: string[] = []) => {
    const vals = Array.from({ length: months }, (_, i) => val(k, i, child)), total = vals.reduce((a, b) => a + b, 0);
    const before = (child ? s.cmp.byCat : s.byCat ? s.cmp.byCat : s.cmp.byGroup).get(k)?.[kind] || 0;
    const now = (child ? s.sums.byCat : s.byCat ? s.sums.byCat : s.sums.byGroup).get(k)?.[kind] || 0;
    const p = s.cmpPeriods.length ? change(now, before) : null;
    return `<tr class="${child ? 'child' : ''}"><th scope="row">${catCell(k, child, label)}${sub.length > 1 ? expandBtn(k, sub.length) : ''}</th>
      ${vals.map((v, i) => `<td class="hm" data-action="st-cell" data-i="${i}" data-key="${esc(k)}" ${child || s.byCat ? 'data-exact="1"' : ''} style="--a:${v ? (8 + Math.sqrt(v / max) * 72).toFixed(0) : 0}%;--hue:${hue}" title="${esc(name(k))} · ${esc(monthNames[i])}: ${esc(money(v, cur))}">${v ? esc(short(v / 100)) : ''}</td>`).join('')}
      <td class="r num"><b>${esc(short(total / 100))}</b></td><td class="r num muted">${esc(short(total / elapsed / 100))}</td>
      <td class="r num ${p === null ? 'muted' : (p > 0) === (kind === 'inc') ? 'good' : 'bad'}">${p === null ? (before ? '' : now ? 'new' : '') : pctText(p)}</td></tr>`;
  };
  const rows = keys.map(k => {
    const sub = subKeys(s, k, kind);
    return row(k, false, '', sub) + (ui.expanded.has(k) && sub.length > 1 ? sub.map(x => row(x, true, x === k ? `${name(k)} (other)` : '')).join('') : '');
  }).join('');
  return `<div class="card span-2"><h2><span class="h-em">🗓</span>Month by month<span class="spacer"></span>${kindSeg(kind)}</h2>
    <div class="hm-wrap"><table class="heatmap"><thead><tr><th></th>${monthNames.map(m => `<th>${esc(m)}</th>`).join('')}<th class="r">Total</th><th class="r">Avg/mo</th><th class="r" title="Change vs ${esc(s.cmpLabel)}">Δ</th></tr></thead>
    <tbody>${rows}</tbody></table></div><p class="muted small" style="margin:8px 0 0">Darker is more. Tap a month to see its transactions. Avg/mo is over the ${elapsed} month${elapsed === 1 ? '' : 's'} so far.</p></div>`;
}

// calendar: each day of the month shaded by what was spent
function calendarCard(s: Statement) {
  const { span, daily, cur } = s, now = today(), max = Math.max(1, ...daily.values());
  const ws = weekStart(), lead = (parseDay(span.from).getDay() - ws + 7) % 7, cells: string[] = [];
  const names = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'], heads = [...names.slice(ws), ...names.slice(0, ws)];
  for (let i = 0; i < lead; i++) cells.push('<span class="cal-day pad"></span>');
  for (let d = span.from; d <= span.to; d = addDays(d, 1)) {
    const v = daily.get(d) || 0, future = d > now;
    cells.push(`<button class="cal-day ${future ? 'future' : ''} ${!v && !future ? 'nospend' : ''} ${d === now ? 'today' : ''}" data-action="st-day" data-date="${d}" style="--a:${v ? (10 + Math.sqrt(v / max) * 70).toFixed(0) : 0}%" title="${esc(weekdayDate(d))}: ${esc(v ? money(v, cur) : future ? '' : 'no spending')}" ${future ? 'disabled' : ''}>
      <span class="cal-n">${+d.slice(8)}</span><span class="cal-v">${v ? esc(short(v / 100)) : !future ? '🌱' : ''}</span></button>`);
  }
  const ns = s.noSpend;
  return `<div class="card"><h2><span class="h-em">🗓</span>Daily spending</h2>
    <div class="cal">${heads.map(w => `<span class="cal-w">${w}</span>`).join('')}${cells.join('')}</div>
    <p class="muted small" style="margin:10px 0 0">🌱 ${ns.days} ${s.byCat ? `day${ns.days === 1 ? '' : 's'} without any` : `no-spend day${ns.days === 1 ? '' : 's'}`}${ns.longest.days > 1 ? ` · longest run ${ns.longest.days} days` : ''}${ns.gaps.length && !s.byCat ? ` · nothing logged for ${ns.gaps[0].days} days in a row` : ''}. Darker is more.</p></div>`;
}

// the table: every group (or category) with this period, the compared one, the change and share
type SortKey = 'name' | 'now' | 'before' | 'delta' | 'pct' | 'share' | 'n';
let tableSort: { key: SortKey; asc: boolean } = { key: 'now', asc: false };

function tableCard(s: Statement, kind: Kind) {
  const keys = keysOf(s, kind), cur = s.cur, total = s.sums[kind] || 1, has = s.cmpPeriods.length > 0;
  const rowData = (k: string, child: boolean) => {
    const now = (child || s.byCat ? s.sums.byCat : s.sums.byGroup).get(k), before = (child || s.byCat ? s.cmp.byCat : s.cmp.byGroup).get(k);
    const a = now?.[kind] || 0, b = before?.[kind] || 0;
    return { k, a, b, d: a - b, p: change(a, b), share: a / total, n: (kind === 'exp' ? now?.ne : now?.ni) || 0 };
  };
  const v = (r: ReturnType<typeof rowData>): number | string => ({ name: name(r.k).toLowerCase(), now: r.a, before: r.b, delta: r.d, pct: r.p ?? Infinity, share: r.share, n: r.n }[tableSort.key]);
  const sorted = keys.map(k => rowData(k, false)).sort((x, y) => { const a = v(x), b = v(y), c = a < b ? -1 : a > b ? 1 : 0; return tableSort.asc ? c : -c; });
  const good = (d: number) => (d > 0) === (kind === 'inc');
  const tr = (r: ReturnType<typeof rowData>, child: boolean, label = '', sub: string[] = []) => `<tr class="${child ? 'child' : ''}" data-action="cat-drill" data-id="${esc(r.k)}" ${child || s.byCat ? 'data-exact="1"' : ''} style="cursor:pointer">
    <td>${catCell(r.k, child, label)}${sub.length > 1 ? expandBtn(r.k, sub.length) : ''}</td>
    <td class="r num"><b>${money(r.a, cur, { noCents: true })}</b></td>
    ${has ? `<td class="r num muted">${money(r.b, cur, { noCents: true })}</td><td class="r num ${r.d ? (good(r.d) ? 'good' : 'bad') : 'muted'}">${Math.round(r.d / 100) ? money(r.d, cur, { sign: true, noCents: true }) : '–'}</td><td class="r num hide-narrow ${r.p === null ? 'muted' : good(r.d) ? 'good' : 'bad'}">${r.p === null ? (r.a ? 'new' : '') : pctText(r.p)}</td>` : ''}
    <td class="r hide-narrow"><span class="share"><span style="width:${(r.share * 100).toFixed(1)}%;background:${colorOf(r.k)}"></span></span>${(r.share * 100).toFixed(1)}%</td>
    <td class="r num muted hide-narrow">${r.n}</td></tr>`;
  const head = (key: SortKey, label: string, cls = 'r') => {
    const on = tableSort.key === key;
    return `<th class="${cls}" ${on ? `aria-sort="${tableSort.asc ? 'ascending' : 'descending'}"` : ''}><button class="th-sort${on ? ' on' : ''}" data-action="st-sort" data-key="${key}">${esc(label)}<span class="sort-ind" aria-hidden="true">${on ? (tableSort.asc ? '▲' : '▼') : ''}</span></button></th>`;
  };
  const body = sorted.map(r => {
    const sub = subKeys(s, r.k, kind);
    return tr(r, false, '', sub) + (ui.expanded.has(r.k) && sub.length > 1 ? sub.map(x => rowData(x, true)).sort((a, b) => b.a - a.a).map(x => tr(x, true, x.k === r.k ? `${name(r.k)} (other)` : '')).join('') : '');
  }).join('');
  return `<div class="card span-2"><h2><span class="h-em">📋</span>${s.byCat ? 'Categories' : 'Groups'} side by side<span class="spacer"></span>${kindSeg(kind)}</h2>
    ${keys.length ? `<div class="hm-wrap"><table class="data st-table"><thead><tr>${head('name', s.byCat ? 'Category' : 'Group', '')}${head('now', periodName(s.mode, s.period, true))}${has ? head('before', cap(s.cmpLabel)) + head('delta', 'Change') + head('pct', '%', 'r hide-narrow') : ''}${head('share', 'Share', 'r hide-narrow')}${head('n', '#', 'r hide-narrow')}</tr></thead>
    <tbody>${body}</tbody><tfoot><tr><td><b>Total</b></td><td class="r num"><b>${money(s.sums[kind], cur, { noCents: true })}</b></td>${has ? `<td class="r num muted">${money(s.cmp[kind], cur, { noCents: true })}</td><td class="r num">${money(s.sums[kind] - s.cmp[kind], cur, { sign: true, noCents: true })}</td><td class="r num hide-narrow">${pctText(change(s.sums[kind], s.cmp[kind]))}</td>` : ''}<td class="r hide-narrow">100%</td><td class="r num muted hide-narrow">${kind === 'exp' ? s.sums.ne : s.sums.ni}</td></tr></tfoot></table></div>` : '<div class="empty">Nothing here yet</div>'}
    ${s.days && has ? `<p class="muted small" style="margin:8px 0 0">This ${s.mode} so far (${s.days} day${s.days === 1 ? '' : 's'}) against all of ${esc(s.cmpLabel)}.</p>` : ''}</div>`;
}

function budgetsCard(s: Statement) {
  if (s.byCat || !data().budgets.length) return '';
  if (s.mode === 'month') return `<div class="card"><h2><span class="h-em">🎯</span>Budgets<span class="spacer"></span><a href="#/budgets">All</a></h2>${budgetRows(s.period)}</div>`;
  if (s.mode === 'week') { // the budgeting month the week ends in (or today's, while it runs)
    const m = monthOf(s.now.to);
    return `<div class="card"><h2><span class="h-em">🎯</span>Budgets <span class="muted small" style="font-weight:500">· ${esc(monthLabel(m))}</span><span class="spacer"></span><a href="#/budgets">All</a></h2>${budgetRows(m)}</div>`;
  }
  // the year: each budget's months, over or within its limit (today's limit, budgets keep no history)
  const cur0 = thisMonth(), months = s.buckets.map((_, i) => `${s.period}-${String(i + 1).padStart(2, '0')}`).filter(m => m <= cur0);
  const rows = budgetStatus(cur0).map(({ b, c, cur }) => {
    const spent = months.map(m => spentFor(b, m)), over = spent.filter(v => v > b.amount).length, total = spent.reduce((a, v) => a + v, 0), limit = b.amount * months.length;
    return { c, cur, spent, over, total, limit, amount: b.amount };
  }).sort((a, b) => b.over - a.over || b.total / (b.limit || 1) - a.total / (a.limit || 1));
  if (!rows.length) return '';
  return `<div class="card"><h2><span class="h-em">🎯</span>Budgets<span class="spacer"></span><a href="#/budgets">All</a></h2>
    ${rows.map(r => `<div class="st-budget"><div class="st-b-head"><span>${esc(r.c.icon)}</span><span class="grow">${esc(r.c.name)}</span><span class="small ${r.over ? 'bad' : 'good'}">${r.over ? `over in ${r.over} of ${months.length} months` : 'within every month'}</span></div>
      <div class="st-strip">${r.spent.map((v, i) => { const p = r.amount ? v / r.amount : 0; return `<span class="${p > 1 ? 'over' : p > 0.8 ? 'near' : 'ok'}" title="${esc(monthLabel(months[i]))}: ${esc(money(v, r.cur))} of ${esc(money(r.amount, r.cur))}"></span>`; }).join('')}</div>
      <div class="small muted">${money(r.total, r.cur, { noCents: true })} of ${money(r.limit, r.cur, { noCents: true })} (${money(r.amount, r.cur, { noCents: true })} a month)</div></div>`).join('')}
    <p class="muted small" style="margin:8px 0 0">Each square is a month: green within, amber over 80%, red over. Measured against today's limits.</p></div>`;
}

function largestCard(s: Statement, kind: Kind) {
  const ids = largest(s.recs, s.now, kind, 8).map(r => r.id), { txs } = data();
  const byId = new Map(txs.map(t => [t.id, t])), list = ids.map(id => byId.get(id)!).filter(Boolean);
  return `<div class="card"><h2><span class="h-em">🧾</span>Largest ${kind === 'exp' ? 'expenses' : 'income'}</h2>${list.length ? `<div class="tx-list">${list.map(txRow).join('')}</div>` : '<div class="empty">Nothing here yet</div>'}</div>`;
}

function recordsCard(s: Statement) {
  const { cur } = s, items: [string, string, string][] = [];
  if (s.mode === 'year' && !s.byCat) {
    const ms = s.monthSums.map((x, i) => ({ x, m: `${s.period}-${String(i + 1).padStart(2, '0')}` })).filter(({ m }) => m <= thisMonth());
    const counted = ms.filter(({ x }) => x.n > 0);
    if (counted.length) {
      const best = counted.reduce((a, b) => (b.x.net > a.x.net ? b : a)), worst = counted.reduce((a, b) => (b.x.net < a.x.net ? b : a)), top = counted.reduce((a, b) => (b.x.exp > a.x.exp ? b : a));
      items.push(['🏆', 'Best month', `${monthLabel(best.m)} · ${money(best.x.net, cur, { sign: true, noCents: true })}`]);
      if (worst.m !== best.m) items.push(['🌧', 'Toughest month', `${monthLabel(worst.m)} · ${money(worst.x.net, cur, { sign: true, noCents: true })}`]);
      items.push(['🛒', 'Biggest spending month', `${monthLabel(top.m)} · ${cash(top.x.exp, cur)}`]);
    }
  } else {
    let topDay = '', topV = 0;
    for (const [d, v] of s.daily) if (v > topV) { topV = v; topDay = d; }
    if (topDay) items.push(['🛒', 'Biggest spending day', `${weekdayDate(topDay)} · ${cash(topV, cur)}`]);
    const wd = [0, 0, 0, 0, 0, 0, 0];
    for (const [d, v] of s.daily) wd[parseDay(d).getDay()] += v;
    const w = wd.indexOf(Math.max(...wd));
    if (s.mode === 'month' && wd[w] > 0) items.push(['📆', 'Spendiest weekday', `${['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][w]} · ${cash(wd[w], cur)}`]);
  }
  const ns = s.noSpend;
  if (!s.byCat) items.push(['🌱', 'No-spend days', `${ns.days}${ns.longest.days > 1 ? ` · longest run ${ns.longest.days} (${shortDate(ns.longest.from)} → ${shortDate(ns.longest.to)})` : ''}`]);
  if (!s.byCat) for (const g of ns.gaps.slice(0, 2)) items.push(['🕳', 'Nothing logged', `${g.days} days · ${shortDate(g.from)} → ${shortDate(g.to)}`]);
  const note = topNote(s.recs, s.now);
  if (note) items.push(['🔁', 'Most frequent', `“${note.note}” × ${note.n} · ${cash(note.sum, cur)}`]);
  if (s.sums.n) items.push(['🧾', 'Average transaction', `${money(Math.round((s.sums.inc + s.sums.exp) / s.sums.n), cur)} over ${s.sums.n}`]);
  return `<div class="card"><h2><span class="h-em">🏅</span>Records</h2><div class="records">${items.map(([em, l, v]) => `<div class="rec"><span class="rec-em">${em}</span><span class="muted small">${esc(l)}</span><b>${esc(v)}</b></div>`).join('')}</div></div>`;
}

// ---- the page ---------------------------------------------------------------------------------

const CMPS: Record<Mode, [string, string][]> = {
  week: [['prev', 'Previous week'], ['avg', '4-week average']],
  month: [['prev', 'Previous month'], ['yoy', 'Same month last year'], ['avg', '12-month average']],
  year: [['prev', 'Previous year'], ['avg', 'Average of earlier years']],
};

/** The toolbar's period stepper and compare picker. */
export function statementTools(mode: Mode) {
  const p = statementPeriod(mode), sp = spanOf(mode, p, startDay()), cmp = mode !== 'month' && ui.report.cmp === 'yoy' ? 'prev' : ui.report.cmp;
  return `<div class="month-nav"><button class="btn icon" data-action="st-step" data-step="-1" aria-label="Previous ${mode}"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>
    <span class="label">${esc(periodName(mode, p))}<span class="range">${esc(shortDate(sp.from))} – ${esc(shortDate(sp.to))}</span></span>
    <button class="btn icon" data-action="st-step" data-step="1" aria-label="Next ${mode}"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button></div>
    <select class="input" data-action="st-cmp" aria-label="Compare with">${CMPS[mode].map(([k, l]) => `<option value="${k}" ${cmp === k ? 'selected' : ''}>vs ${l}</option>`).join('')}</select>`;
}

export const exportButtons = () => `<span class="st-export"><button class="btn small" data-action="st-csv" title="Download the breakdown as CSV">⤓ CSV</button><button class="btn small" data-action="st-print" title="Print or save as PDF">🖨 Print</button></span>`;

/** Half-width cards two by two; an odd one out takes the whole row. */
const pairs = (cards: string[]) => {
  const xs = cards.filter(Boolean);
  if (xs.length % 2) xs[xs.length - 1] = xs[xs.length - 1].replace('class="card"', 'class="card span-2"');
  return xs.join('');
};

export function statementHtml(mode: Mode, cats: Set<string> | null) {
  const s = statement(mode, cats), kind: Kind = s.byCat && s.sums.inc > s.sums.exp ? 'inc' : ui.report.kind;
  const title = periodName(mode, s.period);
  return `<h2 class="print-only">${esc(title)} · ${esc(data().acc.get(scope())?.name || '')}</h2>
    ${reportBrief(s)}
    ${kpis(s)}
    <div class="grid cols-2">
      ${cashFlowCard(s)}
      ${walkCard(s)}
      ${mode === 'year' ? heatmapCard(s, kind) : mode === 'month' ? pairs([calendarCard(s), paceCard(s)]) : ''}
      ${pairs(mode === 'week' ? [paceCard(s), moversCard(s, kind)] : [moversCard(s, kind), recordsCard(s)])}
      ${tableCard(s, kind)}
      ${pairs([budgetsCard(s), largestCard(s, kind), mode === 'week' ? recordsCard(s) : ''])}
    </div>`;
}

export function statementMount(root: HTMLElement, mode: Mode, cats: Set<string> | null) {
  const s = statement(mode, cats), cur = s.cur, format = (v: number) => money(v, cur), axis = (v: number) => short(v / 100);
  const labels = s.mode === 'year' ? s.buckets.map((_, i) => monthLabel(`${s.period}-${String(i + 1).padStart(2, '0')}`, true).split(' ')[0])
    : s.mode === 'week' ? s.buckets.map(b => `${parseDay(b.from).toLocaleDateString('en-US', { weekday: 'short' })} ${+b.from.slice(8)}`)
    : s.buckets.map(b => String(+b.from.slice(8)));
  const tips = s.mode === 'year' ? s.buckets.map((b, i) => `${monthLabel(`${s.period}-${String(i + 1).padStart(2, '0')}`)} · ${shortDate(b.from)} – ${shortDate(b.to)}`) : s.buckets.map(b => dayLabel(b.from));
  const has = s.cmpPeriods.length > 0, future = (i: number) => s.buckets[i].from > today();
  ui.cleanup.push(barChart($('#st-flow', root), {
    title: 'Income and expense', labels, tipTitles: tips, format, short: axis,
    series: [{ name: 'Income', color: 'var(--series-1)', values: s.inc }, { name: 'Expense', color: 'var(--series-2)', values: s.exp }],
    ghost: has && s.mode !== 'month' ? { name: s.cmpLabel, values: [s.ghostInc, s.ghostExp] } : undefined,
    // net only where the bucket has started (a running year's later months would show a flat zero)
    line: s.byCat || s.mode !== 'year' ? undefined : { name: 'Net', color: 'var(--accent)', values: s.inc.filter((_, i) => !future(i)).map((v, i) => v - s.exp[i]) },
    onClick: i => showTxRange(s.buckets[i].from, s.buckets[i].to, { category: ui.report.category, exactCat: ui.report.exactCat }),
  }));
  const pace = root.querySelector<HTMLElement>('#st-pace');
  if (pace) {
    const started = s.buckets.filter((_, i) => !future(i)).length;
    ui.cleanup.push(lineChart(pace, {
      title: 'Spending pace', labels, tipTitles: tips, format, short: axis, name: periodName(s.mode, s.period, true), color: 'var(--series-2)',
      values: cumulative(s.exp).slice(0, started), compare: has ? { name: s.cmpLabel, values: cumulative(s.ghostExp) } : undefined,
    }));
  }
  const w = root.querySelector<HTMLElement>('#st-walk');
  if (w) ui.cleanup.push(waterfallChart(w, { title: 'Balance from start to end', steps: walkSteps(s), format, short: axis }));
}

/** The CSV download: year → each group and category per month; month or week → it against the compared one. */
function exportCsv() {
  const mode = ui.report.mode as Mode, s = statement(mode, lastCats), { kidKeys } = data();
  const rows: (string | number)[][] = [], amt = (v: number) => (v / 100).toFixed(2);
  const monthCols = s.buckets.map((_, i) => `${s.period}-${String(i + 1).padStart(2, '0')}`);
  rows.push(mode === 'year' ? ['Type', 'Group', 'Category', ...monthCols, 'Total', s.cmpLabel] : ['Type', 'Group', 'Category', s.period, s.cmpLabel, 'Transactions']);
  for (const kind of ['exp', 'inc'] as Kind[]) {
    for (const g of keysOf(s, kind)) {
      const line = (k: string, child: boolean) => {
        const pick = (p: { byCat: Map<string, Sums>; byGroup: Map<string, Sums> }) => ((child || s.byCat ? p.byCat : p.byGroup).get(k)?.[kind] || 0);
        const label = [kind === 'exp' ? 'Expense' : 'Income', child ? name(g) : name(k), child ? (k === g ? `${name(g)} (other)` : name(k)) : ''];
        rows.push(mode === 'year' ? [...label, ...s.monthSums.map(m => amt(pick(m))), amt(pick(s.sums)), amt(pick(s.cmp))]
          : [...label, amt(pick(s.sums)), amt(pick(s.cmp)), (child || s.byCat ? s.sums.byCat : s.sums.byGroup).get(k)?.n || 0]);
      };
      line(g, false);
      if (!s.byCat && kidKeys.has(g)) for (const k of subKeys(s, g, kind)) line(k, true);
    }
  }
  const blob = new Blob([csv(rows)], { type: 'text/csv' }), u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = `pennylope-${mode === 'week' ? 'week-' : ''}${s.period}${s.byCat ? '-' + ui.report.category.replace(/[^\w-]+/g, '_') : ''}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}

let lastCats: Set<string> | null = null;
/** The statement's dates, for "Transactions" on the category filter. */
export function statementRange(): [string, string] { const s = statement(ui.report.mode as Mode, lastCats); return [s.span.from, s.span.to]; }
/** reports.ts tells the export which categories the page is narrowed to. */
export const noteCats = (c: Set<string> | null) => { lastCats = c; };

onClick('st-step', el => {
  const mode = ui.report.mode as Mode;
  ui.report[mode] = stepPeriod(mode, statementPeriod(mode), +el.dataset.step!);
  render();
});
onChange('st-cmp', el => { ui.report.cmp = el.value as typeof ui.report.cmp; render(); });
onClick('st-kind', el => { ui.report.kind = el.dataset.kind as Kind; render(); });
onClick('st-sort', (el, e) => {
  e.stopPropagation();
  const key = el.dataset.key as SortKey;
  tableSort = tableSort.key === key ? { key, asc: !tableSort.asc } : { key, asc: key === 'name' };
  render();
});
onClick('st-cell', el => {
  const s = statement('year', lastCats), b = s.buckets[+el.dataset.i!];
  showTxRange(b.from, b.to, { category: el.dataset.key!, exactCat: !!el.dataset.exact, type: ui.report.kind === 'inc' ? 'income' : 'expense' });
});
onClick('st-day', el => showTxRange(el.dataset.date!, el.dataset.date!, { category: ui.report.category, exactCat: ui.report.exactCat }));
onClick('st-csv', exportCsv);
onClick('st-print', () => print());
