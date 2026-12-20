// Overview: briefing, totals, net worth, the month's chart, spending by group, accounts, budgets and recent transactions.
import { defineView } from '../app/router.ts';
import { barChart } from '../components/charts.ts';
import { accIcon, budgetRows, catBars, monthNav, scopePicker, stat, txRow } from '../components/fragments.ts';
import { phoneSync } from '../components/sync-indicator.ts';
import * as db from '../data/db.ts';
import { data } from '../data/derived.ts';
import { totals } from '../data/totals.ts';
import { addDays, addMonths, monthLabel, shortDate, weekdayDate } from '../lib/dates.ts';
import { $, esc, isLocal } from '../lib/dom.ts';
import { money, short } from '../lib/money.ts';
import { briefing } from '../penny/briefing.ts';
import { mountQuick, quickAdd } from '../components/quick-add.ts';
import { netWorthCard, netWorthMount } from '../components/networth.ts';
import { eyeBtn } from '../components/privacy.ts';
import { cardBlock } from '../components/cards.ts';
import { homeCustomizer } from '../components/home-customize.ts';
import { onClick } from '../app/actions.ts';
import { today } from '../lib/dates.ts';
import { weekOf } from '../lib/report.ts';
import { homeLayout } from '../state/home.ts';
import { setAside } from '../data/goals.ts';
import { goalRows } from './goals.ts';
import { holdingsOf, isStockAccount, portDonut, portfolioMount, portStats } from './portfolio.ts';
import { ava, penny, scene } from '../penny/penny.ts';
import { monthEnd, monthStart, weekStart } from '../state/month.ts';
import { currency, scope } from '../state/scope.ts';
import { openStatement, showTxRange, ui } from '../state/ui.ts';
import type { Account } from '../types.ts';

/** First run: how to get data in. */
function onboarding() {
  if (!db.isEmpty()) return '';
  return `<div class="card" style="margin-bottom:16px"><h2>${ava('hello', 40)} Hi, I'm ${esc(penny().name)}, your money's secretary.</h2>
    ${isLocal() ? `<p>No data yet. Import your Money Lover CSV export in <a href="#/settings">Settings</a>, or add a transaction with the + button.</p>`
      : `<p>This device has no data yet. ${db.sync.status === 'unpaired' ? 'It is not paired with your PC: open <b>Settings → Pair a phone</b> on the PC and scan the QR code.' : 'Waiting for the first sync with your PC…'}</p>`}</div>`;
}

function accountRow(a: Account, sc: string) {
  const on = a.id === sc, aside = setAside(a.id);
  return `<div class="row acc-row ${on ? 'on' : ''}" data-action="scope-set" data-id="${esc(a.id)}" role="button" tabindex="0" ${on ? 'aria-current="true"' : 'title="Show this account"'}><span class="acc-ico ${a.currency === 'USD' ? 'usd' : ''}">${accIcon(a)}</span><span class="grow"><span class="name">${esc(a.name)} <span class="badge">${esc(a.currency)}</span></span>${aside ? `<span class="acc-aside muted small">🐷 ${money(aside, a.currency, { noCents: true })} set aside for goals</span>` : ''}</span><span class="num" style="font-weight:600">${money(data().balance.get(a.id) || 0, a.currency)}</span></div>`;
}

/** Overview's sections, by id. Each gets what the page worked out once; '' leaves a section out (nothing to show). */
type Ctx = ReturnType<typeof context>;
function context() {
  const cur = currency(), m = ui.month, from = monthStart(m), to = monthEnd(m);
  const sc = scope(), T = totals(from, to, cur);
  // a stock account shows its portfolio in place of income and expense
  return { cur, m, from, to, sc, T, port: isStockAccount(sc) ? holdingsOf(sc) : null };
}
const span = (wide: boolean) => (wide ? 'span-2' : '');

const SECTION: Record<string, (c: Ctx, wide: boolean) => string> = {
  quick: () => (db.isEmpty() ? '' : quickAdd()),
  briefing: () => briefing(),
  stats({ cur, m, sc, T, port }) {
    const { accounts, balance } = data(), inScope = (a: Account) => (sc ? a.id === sc : a.currency === cur && !a.archived);
    const bal = accounts.filter(inScope).reduce((s, a) => s + (balance.get(a.id) || 0), 0);
    const prev = totals(monthStart(addMonths(m, -1)), monthEnd(addMonths(m, -1)), cur);
    const delta = prev.exp ? Math.round(((T.exp - prev.exp) / prev.exp) * 100) : null;
    return `<div class="grid cols-4 home-stats">
      ${stat(sc ? 'Balance' : 'Total balance', money(bal, cur), sc ? esc(data().acc.get(sc)!.name) : `${accounts.filter(inScope).length} accounts`, '', '💰', 'hero')}
      ${port ? (st => st.invested + st.unrealized + st.realized)(portStats(port, cur)) : `${stat('Income', money(T.inc, cur), esc(monthLabel(m, true)), 'inc', '📥', 't-inc')}
      ${stat('Expense', money(T.exp, cur), delta === null ? '' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)}% vs last month`, 'exp', '📤', 't-exp')}
      ${stat('Net', money(T.net, cur, { sign: true }), `${T.n} transactions`, T.net >= 0 ? 'inc' : 'exp', '📊', T.net >= 0 ? 't-acc' : 't-exp')}`}
    </div>`;
  },
  networth: () => netWorthCard(),
  chart: ({ from, to, port }) => port
    ? `<div class="card span-2"><h2><span class="h-em">📈</span>Invested over time <span class="muted small hide-narrow" style="font-weight:500">· month end</span><span class="spacer"></span><a href="#/reports">Reports</a></h2>
      <div class="chart" id="c-invested"></div></div>`
    : `<div class="card span-2"><h2><span class="h-em">📈</span>Income vs Expense <span class="muted small hide-narrow" style="font-weight:500">· ${esc(shortDate(from))} – ${esc(shortDate(to))}, per day</span><span class="spacer"></span><a href="#/reports">Reports</a></h2>
      <div class="legend"><span><i style="background:var(--series-1)"></i>Income</span><span><i style="background:var(--series-2)"></i>Expense</span></div>
      <div class="chart" id="c-12m"></div></div>`,
  // a stock account's spending is buying shares: show what it holds instead
  spending: ({ cur, m, T, port }, wide) => port
    ? `<div class="card ${span(wide)}"><h2><span class="h-em">💼</span>Portfolio<span class="spacer"></span><a href="#/reports">Details</a></h2>${portDonut(port, cur)}</div>`
    : `<div class="card ${span(wide)}"><h2><span class="h-em">🧾</span>Spending by group<span class="spacer"></span><span class="muted small">${esc(monthLabel(m, true))}</span></h2>${catBars(T, 'exp', cur, 8)}</div>`,
  cards: (_, wide) => {
    const ks = data().cards.filter(k => !k.archived);
    return ks.length ? `<div class="card ${span(wide)}"><h2><span class="h-em">💳</span>Credit cards<span class="spacer"></span><a href="#/manage">Manage</a></h2><div class="cc-list">${ks.map(k => cardBlock(k)).join('')}</div></div>` : '';
  },
  accounts: ({ sc }, wide) => `<div class="card ${span(wide)}"><h2><span class="h-em">🏦</span>Accounts<span class="spacer"></span><a href="#/manage">Manage</a></h2><div class="rows">
      ${data().accounts.filter(a => !a.archived).map(a => accountRow(a, sc)).join('') || '<div class="empty">No accounts</div>'}</div></div>`,
  budgets: ({ m }, wide) => (data().budgets.length ? `<div class="card ${span(wide)}"><h2><span class="h-em">🎯</span>Budgets<span class="spacer"></span><a href="#/budgets">All</a></h2>${budgetRows(m, 4)}</div>` : ''),
  goals: (_, wide) => { const g = goalRows(3); return g ? `<div class="card ${span(wide)}"><h2><span class="h-em">🚩</span>Goals<span class="spacer"></span><a href="#/goals">All</a></h2>${g}</div>` : ''; },
  recent({ to, sc }) {
    const recent = data().txs.filter(t => t.date <= to && (!sc || t.account_id === sc)).slice(0, 6);
    return `<div class="card span-2"><h2><span class="h-em">🕒</span>Recent<span class="spacer"></span><a href="#/transactions">All transactions</a></h2>${recent.length ? `<div class="tx-list">${recent.map(txRow).join('')}</div>` : '<div class="empty">No transactions</div>'}</div>`;
  },
  week({ cur }, wide) {
    // this week so far against the whole week before, as Reports → Week compares them
    const now = today(), from = weekOf(now, weekStart()), T = totals(from, now, cur), prev = totals(addDays(from, -7), addDays(from, -1), cur);
    const days = Math.round((Date.parse(now) - Date.parse(from)) / 864e5) + 1;
    const d = prev.exp ? Math.round(((T.exp - prev.exp) / prev.exp) * 100) : null;
    return `<div class="card ${span(wide)}"><h2><span class="h-em">📅</span>This week<span class="spacer"></span><button class="link" data-action="home-week">Week report</button></h2>
      <div class="home-week"><div><div class="muted small">Spent, ${days} day${days > 1 ? 's' : ''} so far</div><div class="value num exp">${money(T.exp, cur)}</div><div class="muted small">${T.n} transactions · from ${esc(shortDate(from))}</div></div>
      <div><div class="muted small">The whole week before</div><div class="value num">${money(prev.exp, cur)}</div><div class="muted small">${d === null ? '' : d <= 0 ? `${Math.abs(d)}% left to match it` : `${d}% more already`}</div></div></div>
      ${catBars(T, 'exp', cur, 4)}</div>`;
  },
  largest({ cur, m, from, to, sc }, wide) {
    const { acc } = data();
    const big = data().txs.filter(t => t.date >= from && t.date <= to && t.amount < 0 && !t.transfer_id && !t.exclude_report && (!sc || t.account_id === sc) && acc.get(t.account_id)?.currency === cur)
      .sort((a, b) => a.amount - b.amount).slice(0, 5);
    return `<div class="card ${span(wide)}"><h2><span class="h-em">🧾</span>Largest expenses<span class="spacer"></span><span class="muted small">${esc(monthLabel(m, true))}</span></h2>${big.length ? `<div class="tx-list">${big.map(txRow).join('')}</div>` : '<div class="empty">No expenses this month</div>'}</div>`;
  },
};

defineView('', {
  html() {
    const c = context();
    const body = homeLayout().filter(s => s.on).map(s => SECTION[s.id]?.(c, s.wide) || '').join('');
    return `${onboarding()}
    <div class="page-head">${scene('home', 56)}<h1>Overview</h1>${phoneSync()}${eyeBtn()}${scopePicker()}${monthNav(c.m, 'month')}</div>
    <div class="grid cols-2 home">${body}</div>
    <div class="home-foot"><button class="btn" data-action="home-customize"><svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>Customize Overview</button></div>`;
  },
  mount(root) {
    mountQuick(root);
    netWorthMount();
    const sc = scope();
    if (isStockAccount(sc)) { portfolioMount(root, sc); return; } // its donut and invested-over-time chart
    if (!root.querySelector('#c-12m')) return; // the chart is hidden
    // income and expense per day of the month chosen at the top (this month by default)
    const cur = currency(), days: string[] = [];
    for (let d = monthStart(ui.month), end = monthEnd(ui.month); d <= end; d = addDays(d, 1)) days.push(d);
    const ts = days.map(d => totals(d, d, cur));
    ui.cleanup.push(barChart($('#c-12m', root), {
      title: 'Income and expense per day', labels: days.map(d => String(+d.slice(8))), tipTitles: days.map(weekdayDate),
      series: [{ name: 'Income', color: 'var(--series-1)', values: ts.map(t => t.inc) }, { name: 'Expense', color: 'var(--series-2)', values: ts.map(t => t.exp) }],
      format: v => money(v, cur), short: v => short(v / 100),
      onClick: i => showTxRange(days[i], days[i]),
    }));
  },
});

onClick('home-customize', () => homeCustomizer());
onClick('home-week', () => openStatement('week', weekOf(today(), weekStart())));
