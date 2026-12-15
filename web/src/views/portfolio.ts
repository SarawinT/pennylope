// Reports for a stock account: the whole portfolio grouped by symbol, at what was paid (average cost)
// and, once prices are in, at today's market price (checked on entering the page or on Refresh).
import { onClick } from '../app/actions.ts';
import { render } from '../app/router.ts';
import { lineChart } from '../components/charts.ts';
import { donut, mountDonuts, stat, type DonutSlice } from '../components/fragments.ts';
import { data } from '../data/derived.ts';
import { portfolio, valuation, type Holding, type Portfolio, type Valued } from '../data/portfolio.ts';
import { loadPrices, needPrices, prices, pricesDue } from '../data/quotes.ts';
import { monthLabel, shortDate, today } from '../lib/dates.ts';
import { esc } from '../lib/dom.ts';
import { decimal, money, short } from '../lib/money.ts';
import { monthEnd, monthsBetween } from '../state/month.ts';
import { ui, openTransactions } from '../state/ui.ts';

const txsOf = (accountId: string) => data().txs.filter(t => t.account_id === accountId);
/** A short tag for the symbol's bar: letters and digits only, up to 4. */
const tag = (s: string) => s.replace(/[^A-Za-z0-9]/g, '').slice(0, 4);
/** "2 Apr 26": short enough for a phone, with the year. */
const day = shortDate;
const shares = (h: Holding) => h.shares === null ? '<span class="muted">–</span>' : decimal(h.shares, 7);
const signed = (v: number, cur: string) => v ? `<span class="${v > 0 ? 'inc' : 'exp'}">${money(v, cur, { sign: true })}</span>` : '<span class="muted">–</span>';

/** Is this account a stock account? */
export const isStockAccount = (id: string) => !!id && data().acc.get(id)?.type === 'stock';

/** A stock account's holdings now. */
export const holdingsOf = (accountId: string) => portfolio(txsOf(accountId));

/**
 * Holdings as a donut, by cost: up to 6 get a colour of their own (--cat-1…); with 7 or more,
 * 7 do and the rest fold into a gray "Other", which always sits between --cat-7 and --cat-1:
 * those two are too alike to touch. Slices and legend rows open the symbol's trades.
 */
export function portDonut(p: Portfolio, cur: string) {
  const all = p.open, n = all.length <= 6 ? all.length : all.length === 7 ? 6 : 7;
  const rows: DonutSlice[] = all.slice(0, n).map((h, i) => ({
    v: h.cost, name: h.symbol, color: `var(--cat-${i + 1})`,
    attrs: `data-action="port-symbol" data-symbol="${esc(h.symbol)}" tabindex="0" role="button"`,
  }));
  const rest = all.slice(n);
  if (rest.length) rows.push({ v: rest.reduce((s, h) => s + h.cost, 0), name: `Other (${rest.length}): ${rest.map(h => h.symbol).join(', ')}`, color: 'var(--axis)' });
  return donut(rows, cur, 'Portfolio by cost', `${all.length} holding${all.length === 1 ? '' : 's'}`);
}

/** Bars or a circle for Allocation on the Portfolio report, kept across restarts. */
const VIEW_KEY = 'portView';
const allocView = () => (localStorage.getItem(VIEW_KEY) === 'bars' ? 'bars' : 'pie');

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/**
 * The Holdings table's columns. units: true for columns that need share counts, false for the one
 * shown only without them. v gives what the column sorts by; null (no price yet) always sorts last.
 */
interface Col { key: string; label: string; units?: boolean; v: (h: Holding, x: Valued | undefined) => number | string | null }
const COLS: Col[] = [
  { key: 'symbol', label: 'Symbol', v: h => h.symbol },
  { key: 'shares', label: 'Shares', units: true, v: h => h.shares },
  { key: 'avg', label: 'Avg cost', units: true, v: h => h.avgCost },
  { key: 'price', label: 'Price', units: true, v: (_, x) => x?.price ?? null },
  { key: 'cost', label: 'Invested', v: h => h.cost },
  { key: 'value', label: 'Value', units: true, v: (_, x) => x?.value ?? null },
  { key: 'unrealized', label: 'Unrealized', units: true, v: (_, x) => x?.unrealized ?? null },
  { key: 'share', label: 'Share', v: h => h.cost },
  { key: 'realized', label: 'Realized', units: true, v: h => h.realized },
  { key: 'last', label: 'Last trade', units: false, v: h => h.last },
];
const colsFor = (units: boolean) => COLS.filter(c => c.units === undefined || c.units === units);

/** How Holdings is sorted, kept across restarts: biggest investment first unless a header was clicked. */
const SORT_KEY = 'portSort';
function holdSort(units: boolean): { col: Col; asc: boolean } {
  const [key, dir] = (localStorage.getItem(SORT_KEY) || '').split(':');
  const col = colsFor(units).find(c => c.key === key);
  return col ? { col, asc: dir === 'asc' } : { col: COLS.find(c => c.key === 'cost')!, asc: false };
}
function sortHoldings(hs: Holding[], byS: Map<string, Valued>, { col, asc }: { col: Col; asc: boolean }) {
  return hs.map(h => ({ h, k: col.v(h, byS.get(h.symbol)) })).sort((a, b) => {
    if (a.k === null || b.k === null) return a.k === b.k ? b.h.cost - a.h.cost : a.k === null ? 1 : -1;
    const d = typeof a.k === 'string' ? a.k.localeCompare(b.k as string) : a.k - (b.k as number);
    return (asc ? d : -d) || b.h.cost - a.h.cost;
  }).map(r => r.h);
}

/** The symbols worth a price check: open holdings with share counts. */
const priceable = (p: Portfolio) => p.open.filter(h => h.shares !== null).map(h => h.symbol);
/** True while prices are being checked (or about to be, on this draw). */
const checking = (p: Portfolio) => prices.loading || pricesDue(priceable(p));
const pctOf = (part: number, whole: number) => `${part >= 0 ? '+' : ''}${((part / whole) * 100).toFixed(1)}%`;

/** The portfolio at today's prices, as far as they're known. */
export const valued = (p: Portfolio, cur: string) => valuation(p, prices.quotes, cur);

/** The portfolio's headline tiles, by name. */
export function portStats(p: Portfolio, cur: string) {
  const all = [...p.open, ...p.closed], count = (f: (h: Holding) => number) => all.reduce((s, h) => s + f(h), 0);
  const nBuys = count(h => h.buys), nSells = count(h => h.sells);
  // realized profit and market value need share counts; funds kept by amount only have none
  const pricedSells = count(h => (h.shares === null ? 0 : h.sells)), top = p.open[0];
  const pct = (v: number) => (p.invested ? (v / p.invested) * 100 : 0);
  const v = valued(p, cur), n = priceable(p).length, wait = checking(p);
  const unpriced = n - v.priced, partly = v.priced && unpriced ? ` · ${unpriced} without a price` : '';
  const none = wait ? ['…', 'checking prices'] : !n ? ['–', 'needs share counts'] : ['–', prices.error ? 'couldn\'t get prices' : 'no prices found'];
  return {
    invested: stat('Invested', money(p.invested, cur), `in ${plural(p.open.length, 'holding')}`, '', '💼', 't-acc'),
    value: v.priced ? stat('Market value', money(v.value, cur), `at latest prices${partly}`, '', '📊', 't-acc') : stat('Market value', none[0], none[1], '', '📊', 't-acc'),
    unrealized: v.priced
      ? stat('Unrealized profit', money(v.unrealized, cur, { sign: true }), `${v.pricedCost ? pctOf(v.unrealized, v.pricedCost) : ''} on ${money(v.pricedCost, cur)}${partly}`, v.unrealized >= 0 ? 'inc' : 'exp', '📈', v.unrealized >= 0 ? 't-inc' : 't-exp')
      : stat('Unrealized profit', none[0], none[1], '', '📈', 't-acc'),
    realized: pricedSells ? stat('Realized profit', money(p.realized, cur, { sign: true }), `from ${plural(pricedSells, 'sell')}`, p.realized >= 0 ? 'inc' : 'exp', '💰', p.realized >= 0 ? 't-inc' : 't-exp')
      : stat('Realized profit', '–', nSells ? 'needs share counts and prices on the sells' : 'nothing sold yet', '', '💰', 't-acc'),
    biggest: stat('Biggest holding', top ? esc(top.symbol) : '–', top ? `${pct(top.cost).toFixed(1)}% · ${money(top.cost, cur)}` : '', '', '🏆', 't-acc'),
    trades: stat('Trades', String(nBuys + nSells), `${plural(nBuys, 'buy')} · ${plural(nSells, 'sell')}`, '', '🧾', 't-acc'),
  };
}

/** "Prices checked at 14:32 · Refresh", or what's going on with them. '' when nothing can have a price. */
function pricesLine(p: Portfolio) {
  const syms = priceable(p);
  if (!syms.length) return '';
  const missing = syms.filter(s => prices.missing.has(s));
  const btn = `<button class="btn small" data-action="prices-refresh" data-symbols="${esc(syms.join(','))}" ${checking(p) ? 'disabled' : ''}>↻ Refresh</button>`;
  const state = checking(p) ? 'Checking prices…'
    : prices.error ? `Couldn't get prices: ${esc(prices.error)}`
    : prices.at ? `Prices checked at ${new Date(prices.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}${missing.length ? ` · no price for ${esc(missing.join(', '))}` : ''}` : '';
  return `<div class="prices-line muted small"><span class="grow">${state}</span>${btn}</div>`;
}

/** The page body below the head, for stock account `accountId`. */
export function portfolioHtml(accountId: string) {
  const cur = data().acc.get(accountId)?.currency || 'USD', p = portfolio(txsOf(accountId));
  if (!p.open.length && !p.closed.length) {
    return `<div class="card empty">No trades yet. Give a transaction in this account a symbol and its holdings show up here.</div>`;
  }
  const pct = (v: number) => p.invested ? (v / p.invested) * 100 : 0;
  const top = p.open[0], max = top?.cost || 1;
  // share columns and realized profit need share counts; funds kept by amount only have none
  const units = [...p.open, ...p.closed].some(h => h.shares !== null);
  const v = valued(p, cur), wait = checking(p), byS = new Map<string, Valued>(v.holdings.map(h => [h.symbol, h]));
  const dash = '<span class="muted">–</span>', pending = wait ? '<span class="muted">…</span>' : dash;
  const why = (h: Holding) => esc(prices.missing.get(h.symbol) || (h.shares === null ? 'no share count' : 'no price'));
  const unitCells = (h: Holding) => {
    if (!units) return '';
    const x = byS.get(h.symbol)!;
    return `<td class="r num">${shares(h)}</td>
      <td class="r num">${h.avgCost === null ? dash : money(Math.round(h.avgCost * 100), cur)}</td>
      <td class="r num" ${x.price === null ? `title="${why(h)}"` : ''}>${x.price === null ? pending : money(Math.round(x.price * 100), cur)}</td>`;
  };
  const valueCells = (h: Holding) => {
    if (!units) return '';
    const x = byS.get(h.symbol)!;
    return x.value === null ? `<td class="r num">${pending}</td><td class="r num">${pending}</td>`
      : `<td class="r num">${money(x.value, cur)}</td><td class="r num"><span class="${x.unrealized! >= 0 ? 'inc' : 'exp'}">${money(x.unrealized!, cur, { sign: true })}</span><span class="pct">${h.cost ? pctOf(x.unrealized!, h.cost) : ''}</span></td>`;
  };
  const bars = p.open.map(h => `<div class="cbar" tabindex="0" role="button" data-action="port-symbol" data-symbol="${esc(h.symbol)}" title="Show ${esc(h.symbol)} trades">
      <span class="ico sym" aria-hidden="true">${esc(tag(h.symbol))}</span>
      <span class="nm">${esc(h.symbol)}${h.shares !== null ? ` <span class="muted small">${decimal(h.shares, 4)} sh</span>` : ''}</span>
      <span class="v num">${money(h.cost, cur)}<span class="pct">${pct(h.cost).toFixed(1)}%</span></span>
      <span class="track"><span class="fill" style="width:${((h.cost / max) * 100).toFixed(1)}%"></span></span></div>`).join('');
  const sort = holdSort(units);
  const head = colsFor(units).map(c => {
    const on = c === sort.col, ind = on ? (sort.asc ? '▲' : '▼') : '';
    return `<th class="${c.key === 'symbol' ? '' : 'r'}" ${on ? `aria-sort="${sort.asc ? 'ascending' : 'descending'}"` : ''}><button class="th-sort${on ? ' on' : ''}" data-action="port-sort" data-key="${c.key}" title="Sort by ${esc(c.label.toLowerCase())}">${esc(c.label)}<span class="sort-ind" aria-hidden="true">${ind}</span></button></th>`;
  }).join('');
  const rows = sortHoldings(p.open, byS, sort).map(h => `<tr data-action="port-symbol" data-symbol="${esc(h.symbol)}" style="cursor:pointer">
      <td><b>${esc(h.symbol)}</b></td>${unitCells(h)}
      <td class="r num">${money(h.cost, cur)}</td>${valueCells(h)}<td class="r num">${pct(h.cost).toFixed(1)}%</td>
      ${units ? `<td class="r num">${signed(h.realized, cur)}</td>` : `<td class="r muted">${esc(day(h.last))}</td>`}</tr>`).join('');
  const closed = p.closed.map(h => `<tr data-action="port-symbol" data-symbol="${esc(h.symbol)}" style="cursor:pointer">
      <td><b>${esc(h.symbol)}</b></td><td class="r">${h.buys} / ${h.sells}</td>${units ? `<td class="r num">${signed(h.realized, cur)}</td>` : ''}<td class="r muted">${esc(day(h.last))}</td></tr>`).join('');
  const st = portStats(p, cur);
  return `<p class="muted small" style="margin:-6px 0 8px">All time, at what you paid (average cost, fees included)${units ? ', and at the latest market price, checked when you open this page' : ''}.</p>
    ${pricesLine(p)}
    <div class="grid cols-4" style="margin-bottom:16px">
      ${units ? st.invested + st.value + st.unrealized + st.realized : st.invested + st.realized + st.biggest + st.trades}
    </div>
    <div class="grid cols-2">
      <div class="card"><h2><span class="h-em">🥧</span>Allocation <span class="muted small" style="font-weight:500">· by cost</span><span class="spacer"></span>
        <div class="seg seg-sm" role="group" aria-label="View">${([['bars', 'Bars'], ['pie', 'Circle']] as const).map(([k, l]) => `<button data-action="port-view" data-view="${k}" class="${allocView() === k ? 'on' : ''}" aria-pressed="${allocView() === k}">${l}</button>`).join('')}</div></h2>
        ${allocView() === 'pie' ? portDonut(p, cur) : bars || '<div class="empty">Nothing held</div>'}</div>
      <div class="card"><h2><span class="h-em">📈</span>Invested over time <span class="muted small" style="font-weight:500">· month end</span></h2><div class="chart" id="c-invested"></div></div>
      <div class="card span-2"><h2><span class="h-em">💼</span>Holdings</h2><div class="table-scroll"><table class="data ${units ? 'wide' : ''}"><thead><tr>
        ${head}</tr></thead>
        <tbody>${rows}</tbody><tfoot><tr><td><b>Total</b></td>${units ? '<td></td><td></td><td></td>' : ''}<td class="r num"><b>${money(p.invested, cur)}</b></td>
        ${units ? (v.priced ? `<td class="r num"><b>${money(v.value, cur)}</b></td><td class="r num"><b class="${v.unrealized >= 0 ? 'inc' : 'exp'}">${money(v.unrealized, cur, { sign: true })}</b><span class="pct">${v.pricedCost ? pctOf(v.unrealized, v.pricedCost) : ''}</span></td>` : `<td class="r">${pending}</td><td class="r">${pending}</td>`) : ''}
        <td class="r">100%</td>${units ? `<td class="r num">${signed(p.open.reduce((s, h) => s + h.realized, 0), cur)}</td>` : '<td></td>'}</tr></tfoot></table></div></div>
      ${closed ? `<div class="card span-2"><h2><span class="h-em">📦</span>Sold out</h2><div class="table-scroll"><table class="data"><thead><tr>
        <th>Symbol</th><th class="r">Buys / sells</th>${units ? '<th class="r">Realized</th>' : ''}<th class="r">Last sold</th></tr></thead><tbody>${closed}</tbody></table></div></div>` : ''}
    </div>`;
}

export function portfolioMount(root: HTMLElement, accountId: string) {
  const cur = data().acc.get(accountId)?.currency || 'USD', txs = txsOf(accountId);
  mountDonuts(root);
  // prices: checked once per visit (redrawing then shows them), not on every redraw
  needPrices(priceable(portfolio(txs)))?.then(() => render());
  const el = root.querySelector<HTMLElement>('#c-invested');
  const first = txs.filter(t => t.symbol).reduce((m, t) => (t.date < m ? t.date : m), today());
  if (!el) return;
  const months = monthsBetween(first, today());
  ui.cleanup.push(lineChart(el, {
    title: 'Invested over time', labels: months.map(m => monthLabel(m, true)), tipTitles: months.map(m => monthLabel(m)),
    values: months.map(m => portfolio(txs, monthEnd(m)).invested), name: 'Invested',
    color: 'var(--series-1)', format: v => money(v, cur), short: v => short(v / 100),
  }));
}

onClick('prices-refresh', el => {
  const syms = (el.dataset.symbols || '').split(',').filter(Boolean);
  const done = loadPrices(syms, true);
  render(); // show "checking prices"
  done.then(() => render());
});
onClick('port-sort', el => {
  const key = el.dataset.key!, [cur, dir] = (localStorage.getItem(SORT_KEY) || 'cost:desc').split(':');
  // a new column starts A→Z for names and biggest first for numbers and dates; clicking it again flips it
  const asc = key === cur ? dir !== 'asc' : key === 'symbol';
  localStorage.setItem(SORT_KEY, `${key}:${asc ? 'asc' : 'desc'}`);
  render();
});
onClick('port-view', el => { localStorage.setItem(VIEW_KEY, el.dataset.view || 'pie'); render(); });

/** A holding: its trades on Transactions. */
onClick('port-symbol', el => {
  Object.assign(ui.tx, { mode: 'all', q: '', category: '', exactCat: false, type: '', limit: 200, symbol: el.dataset.symbol || '' });
  openTransactions();
});

