// Overview: briefing, totals, the month's chart, spending by group, accounts, budgets and recent transactions.
import { defineView } from '../app/router.ts';
import { barChart } from '../components/charts.ts';
import { accIcon, budgetRows, catBars, monthNav, scopePicker, stat, txRow } from '../components/fragments.ts';
import { phoneSync } from '../components/sync-indicator.ts';
import * as db from '../data/db.ts';
import { data } from '../data/derived.ts';
import { totals } from '../data/totals.ts';
import { addDays, addMonths, monthLabel, parseDay, shortDate } from '../lib/dates.ts';
import { $, esc, isLocal } from '../lib/dom.ts';
import { money, short } from '../lib/money.ts';
import { briefing } from '../penny/briefing.ts';
import { mountQuick, quickAdd } from '../components/quick-add.ts';
import { setAside } from '../data/goals.ts';
import { goalRows } from './goals.ts';
import { holdingsOf, isStockAccount, portDonut, portfolioMount, portStats } from './portfolio.ts';
import { ava, penny, scene } from '../penny/penny.ts';
import { monthEnd, monthStart } from '../state/month.ts';
import { currency, scope } from '../state/scope.ts';
import { showTxRange, ui } from '../state/ui.ts';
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

defineView('', {
  html() {
    const cur = currency(), m = ui.month, from = monthStart(m), to = monthEnd(m);
    const { accounts, balance, budgets, txs } = data();
    const T = totals(from, to, cur);
    const sc = scope(), inScope = (a: Account) => (sc ? a.id === sc : a.currency === cur && !a.archived);
    const bal = accounts.filter(inScope).reduce((s, a) => s + (balance.get(a.id) || 0), 0);
    const prev = totals(monthStart(addMonths(m, -1)), monthEnd(addMonths(m, -1)), cur);
    const delta = prev.exp ? Math.round(((T.exp - prev.exp) / prev.exp) * 100) : null;
    // a stock account shows its portfolio in place of income and expense
    const port = isStockAccount(sc) ? holdingsOf(sc) : null;
    const recent = txs.filter(t => t.date <= to && (!sc || t.account_id === sc)).slice(0, 6), goals = goalRows(3);
    return `${onboarding()}
    <div class="page-head">${scene('home', 56)}<h1>Overview</h1>${phoneSync()}${scopePicker()}${monthNav(m, 'month')}</div>
    ${db.isEmpty() ? '' : quickAdd()}
    ${briefing()}
    <div class="grid cols-4" style="margin-bottom:16px">
      ${stat(sc ? 'Balance' : 'Total balance', money(bal, cur), sc ? esc(data().acc.get(sc)!.name) : `${accounts.filter(inScope).length} accounts`, '', '💰', 'hero')}
      ${port ? (st => st.invested + st.unrealized + st.realized)(portStats(port, cur)) : `${stat('Income', money(T.inc, cur), esc(monthLabel(m, true)), 'inc', '📥', 't-inc')}
      ${stat('Expense', money(T.exp, cur), delta === null ? '' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)}% vs last month`, 'exp', '📤', 't-exp')}
      ${stat('Net', money(T.net, cur, { sign: true }), `${T.n} transactions`, T.net >= 0 ? 'inc' : 'exp', '📊', T.net >= 0 ? 't-acc' : 't-exp')}`}
    </div>
    <div class="grid cols-2">
      ${port ? `<div class="card span-2"><h2><span class="h-em">📈</span>Invested over time <span class="muted small hide-narrow" style="font-weight:500">· month end</span><span class="spacer"></span><a href="#/reports">Reports</a></h2>
        <div class="chart" id="c-invested"></div></div>` : `<div class="card span-2"><h2><span class="h-em">📈</span>Income vs Expense <span class="muted small hide-narrow" style="font-weight:500">· ${esc(shortDate(from))} – ${esc(shortDate(to))}, per day</span><span class="spacer"></span><a href="#/reports">Reports</a></h2>
        <div class="legend"><span><i style="background:var(--series-1)"></i>Income</span><span><i style="background:var(--series-2)"></i>Expense</span></div>
        <div class="chart" id="c-12m"></div></div>`}
      ${port
        // a stock account's spending is buying shares: show what it holds instead
        ? `<div class="card"><h2><span class="h-em">💼</span>Portfolio<span class="spacer"></span><a href="#/reports">Details</a></h2>${portDonut(port, cur)}</div>`
        : `<div class="card"><h2><span class="h-em">🧾</span>Spending by group<span class="spacer"></span><span class="muted small">${esc(monthLabel(m, true))}</span></h2>${catBars(T, 'exp', cur, 8)}</div>`}
      <div class="card"><h2><span class="h-em">🏦</span>Accounts<span class="spacer"></span><a href="#/manage">Manage</a></h2><div class="rows">
        ${accounts.filter(a => !a.archived).map(a => accountRow(a, sc)).join('') || '<div class="empty">No accounts</div>'}
      </div>
      ${budgets.length ? `<h2 style="margin-top:18px"><span class="h-em">🎯</span>Budgets<span class="spacer"></span><a href="#/budgets">All</a></h2>${budgetRows(m, 4)}` : ''}
      ${goals ? `<h2 style="margin-top:18px"><span class="h-em">🚩</span>Goals<span class="spacer"></span><a href="#/goals">All</a></h2>${goals}` : ''}</div>
      <div class="card span-2"><h2><span class="h-em">🕒</span>Recent<span class="spacer"></span><a href="#/transactions">All transactions</a></h2>${recent.length ? `<div class="tx-list">${recent.map(txRow).join('')}</div>` : '<div class="empty">No transactions</div>'}</div>
    </div>`;
  },
  mount(root) {
    mountQuick(root);
    const sc = scope();
    if (isStockAccount(sc)) { portfolioMount(root, sc); return; } // its donut and invested-over-time chart
    // income and expense per day of the month chosen at the top (this month by default)
    const cur = currency(), days: string[] = [];
    for (let d = monthStart(ui.month), end = monthEnd(ui.month); d <= end; d = addDays(d, 1)) days.push(d);
    const ts = days.map(d => totals(d, d, cur));
    const dayName = (d: string) => parseDay(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    ui.cleanup.push(barChart($('#c-12m', root), {
      title: 'Income and expense per day', labels: days.map(d => String(+d.slice(8))), tipTitles: days.map(dayName),
      series: [{ name: 'Income', color: 'var(--series-1)', values: ts.map(t => t.inc) }, { name: 'Expense', color: 'var(--series-2)', values: ts.map(t => t.exp) }],
      format: v => money(v, cur), short: v => short(v / 100),
      onClick: i => showTxRange(days[i], days[i]),
    }));
  },
});
