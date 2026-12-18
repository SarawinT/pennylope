// Net worth on Overview: every open account, worth its balance (a stock account also its unrealized profit at
// today's prices), added up in the main currency. Other currencies are converted at today's rate (data/fx.ts).
import { render } from '../app/router.ts';
import { data } from '../data/derived.ts';
import { foreignCurrencies, mainCurrency, rateFor, saveMarketRates, type Rate } from '../data/fx.ts';
import { needPrices, prices } from '../data/quotes.ts';
import { dateTime } from '../lib/dates.ts';
import { esc } from '../lib/dom.ts';
import { money } from '../lib/money.ts';
import { fxSymbol, netWorth } from '../lib/networth.ts';
import type { Account } from '../types.ts';
import { holdingsOf, valued } from '../views/portfolio.ts';
import { accIcon } from './fragments.ts';

const open = () => data().accounts.filter(a => !a.archived);
const isStock = (a: Account) => a.type === 'stock';

/** Everything the card needs a price for: the stock accounts' holdings and the exchange rates. */
function symbols() {
  const main = mainCurrency(), out = new Set<string>();
  for (const a of open()) if (isStock(a)) for (const h of holdingsOf(a.id).open) if (h.shares !== null) out.add(h.symbol);
  for (const c of foreignCurrencies(main)) out.add(fxSymbol(c, main));
  return [...out];
}

/** An account's worth in its own currency; `market` when part of it is unrealized profit at today's prices. */
function worthOf(a: Account) {
  const bal = data().balance.get(a.id) || 0;
  if (!isStock(a)) return { worth: bal, note: '', market: false };
  const p = holdingsOf(a.id), v = valued(p, a.currency), priceable = p.open.filter(h => h.shares !== null).length;
  if (!p.open.length) return { worth: bal, note: '', market: false };
  if (!v.priced) return { worth: bal, note: prices.loading ? 'checking prices…' : 'at cost, no prices', market: false };
  return { worth: bal + v.unrealized, market: true, note: `${money(v.unrealized, a.currency, { sign: true, noCents: true })} unrealized${v.priced < priceable ? `, ${priceable - v.priced} at cost` : ''}` };
}

/** "≈": the amount moves with the market (share prices or an exchange rate), so it's an estimate. */
const approx = (on: boolean, why: string) => (on ? `<span class="approx" title="${esc(why)}">≈</span>` : '');

const rateText = (cur: string, main: string, r: Rate) =>
  `1 ${cur} = ${money(Math.round(r.rate * 100), main)} · ${r.source === 'own' ? 'your rate' : r.source === 'market' ? `market, ${dateTime(r.time)}` : `last known (${dateTime(r.time)})`}`;

export function netWorthCard() {
  const accs = open();
  if (accs.length < 2) return ''; // one account: its balance says it all
  const main = mainCurrency(), worth = new Map(accs.map(a => [a.id, worthOf(a)]));
  const rates = new Map<string, number>(), known = new Map<string, Rate>();
  for (const c of foreignCurrencies(main)) { const r = rateFor(c, main); if (r) { rates.set(c, r.rate); known.set(c, r); } }
  const { rows, total, missing } = netWorth(accs.map(a => ({ id: a.id, currency: a.currency, worth: worth.get(a.id)!.worth })), main, rates);
  const acc = data().acc;
  // a colour for each account with a share, the same in the bar and the list
  const shown = rows.filter(r => r.share > 0), color = (id: string) => { const i = shown.findIndex(r => r.id === id); return i < 0 ? 'var(--axis)' : `var(--cat-${(i % 7) + 1})`; };
  const bar = shown.map(r => `<span style="width:${(r.share * 100).toFixed(2)}%;background:${color(r.id)}" title="${esc(acc.get(r.id)!.name)}: ${(r.share * 100).toFixed(1)}%"></span>`).join('');
  const list = rows.map(r => {
    const a = acc.get(r.id)!, w = worth.get(r.id)!, foreign = a.currency !== main;
    const est = r.inMain !== null && (w.market || (foreign && known.get(a.currency)?.source !== 'own'));
    const sub = [w.note, foreign && r.rate !== null ? `${money(r.worth, a.currency)} × ${money(Math.round(r.rate * 100), main)}` : '', foreign && r.rate === null ? `no ${a.currency} rate` : ''].filter(Boolean).join(' · ');
    return `<div class="row nw-row" data-action="scope-set" data-id="${esc(a.id)}" role="button" tabindex="0" title="Show this account">
      <i class="nw-dot" style="background:${color(r.id)}"></i>
      <span class="acc-ico">${accIcon(a)}</span>
      <span class="grow"><span class="name">${esc(a.name)} <span class="badge">${esc(a.currency)}</span></span>${sub ? `<span class="muted small nw-sub">${esc(sub)}</span>` : ''}</span>
      <span class="nw-amt"><span class="num">${approx(est, w.market ? 'Includes unrealized profit at today\'s prices' : 'At today\'s exchange rate')}${r.inMain === null ? '–' : money(r.inMain, main)}</span><span class="muted small">${r.share ? `${(r.share * 100).toFixed(1)}%` : ''}</span></span></div>`;
  }).join('');
  // what makes the total an estimate, said once under it
  const marketStocks = rows.some(r => r.inMain !== null && worth.get(r.id)!.market);
  const marketRates = rows.some(r => r.inMain !== null && acc.get(r.id)!.currency !== main && known.get(acc.get(r.id)!.currency)?.source !== 'own');
  const why = [marketStocks ? "stocks at today's prices" : '', marketRates ? "today's exchange rate" : ''].filter(Boolean).join(' and ');
  const rateLines = [...known].map(([c, r]) => esc(rateText(c, main, r)));
  const notes = [...rateLines, ...missing.map(c => `No ${esc(c)} rate yet: ${esc(c)} accounts are left out until the PC can check one, or you set one`)];
  return `<div class="card span-2 nw"><h2><span class="h-em">🌐</span>Net worth <span class="muted small" style="font-weight:500">· in ${esc(main)}</span><span class="spacer"></span><a href="#/settings">Currency</a></h2>
    <div class="nw-total"><span class="value num">${approx(!!why, `An estimate: ${why}`)}${money(total, main)}</span><span class="muted small">${rows.length} accounts${why ? ` · ≈ estimate: ${why}` : ''}</span></div>
    ${bar ? `<div class="nw-bar" aria-hidden="true">${bar}</div>` : ''}
    <div class="rows">${list}</div>
    ${notes.length ? `<p class="muted small" style="margin:10px 0 0">${notes.join('<br>')}</p>` : ''}</div>`;
}

/** Asks for the prices and rates the card needs once per visit, and redraws when they're in. */
export function netWorthMount() {
  if (open().length < 2) return;
  const main = mainCurrency();
  needPrices(symbols())?.then(() => { saveMarketRates(foreignCurrencies(main), main); render(); });
}
