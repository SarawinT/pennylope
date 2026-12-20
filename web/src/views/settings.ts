// Settings: Penny, sync, month start, notifications, logs, appearance, import/export, pairing a phone, AI access.
import { onChange, onClick } from '../app/actions.ts';
import { renderLogs } from '../app/logs.ts';
import { defineView, render } from '../app/router.ts';
import { notificationsCard, showNotifications } from '../components/notifications.ts';
import { phoneSync, syncText } from '../components/sync-indicator.ts';
import { errMsg, toast } from '../components/toast.ts';
import * as db from '../data/db.ts';
import { looksLikeToken, tokenFrom } from '../lib/pairing.ts';
import { foreignCurrencies, mainCurrency, ownRates, rateFor, setOwnRate } from '../data/fx.ts';
import { data } from '../data/derived.ts';
import { parseDecimal } from '../lib/calc.ts';
import { hideOn } from '../components/privacy.ts';
import { dateTime, monthLabel, shortDate, today } from '../lib/dates.ts';
import { $, $maybe, esc, isLocal } from '../lib/dom.ts';
import { pennyCard } from '../penny/customizer.ts';
import { monthEnd, monthStart, startDay, thisMonth, weekStart } from '../state/month.ts';
import { ui } from '../state/ui.ts';
import { VERSION } from '../version.ts';
import { scene } from '../penny/penny.ts';

type Theme = 'system' | 'light' | 'dark';
const THEMES: [Theme, string][] = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];

/** Where the pennylope binary is, for the MCP setup commands (asked from the PC). */
let binPath = '/path/to/pennylope';
export async function loadBinPath() {
  if (!isLocal()) return;
  try {
    const i: { bin?: string } = await (await db.api('/api/info')).json();
    if (i.bin) binPath = i.bin;
  } catch { /* the PC isn't answering */ }
}

async function showPcVersion(root: HTMLElement) {
  const el = $maybe('#pc-version', root);
  try {
    const v: string = (await (await db.api('/api/info')).json()).version;
    if (!el?.isConnected) return;
    el.textContent = v ? `v${v}` : 'unknown';
    if (v && v !== VERSION) $('#version-note', root).hidden = false;
  } catch { if (el) el.textContent = "can't reach the PC"; }
}

function monthCard() {
  const m = thisMonth(), ws = weekStart();
  return `<div class="card"><h2><span class="h-em">📆</span>Month &amp; week</h2>
    <label class="field">Months start on day<select class="input" data-action="month-start" style="max-width:120px">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${startDay() === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
    <p class="muted small" style="margin:6px 0 0">${startDay() === 1 ? 'Calendar months.' : `This month (${esc(monthLabel(m))}) runs ${esc(shortDate(monthStart(m)))} – ${esc(shortDate(monthEnd(m)))}. Budgets, the dashboard and “this month” reports follow it.`}</p>
    <label class="field" style="margin-top:12px">Weeks start on<select class="input" data-action="week-start" style="max-width:160px">${['Sunday', 'Monday'].map((d, i) => `<option value="${i}" ${ws === i ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
    <p class="muted small" style="margin:6px 0 0">For the Week report and the calendars.</p>
  </div>`;
}

// Net worth's currency, and the rates other currencies are converted at (the market's unless you set one).
const COMMON = ['THB', 'USD', 'EUR', 'GBP', 'JPY', 'CNY', 'SGD', 'HKD', 'AUD'];
function currencyCard() {
  const main = mainCurrency(), all = [...new Set([main, ...data().currencies, ...COMMON])], own = ownRates();
  const rows = foreignCurrencies(main).map(c => {
    const r = rateFor(c, main), market = r && r.source !== 'own' ? r.rate : null;
    return `<label class="field fx-row">1 ${esc(c)} in ${esc(main)}<input class="input num" inputmode="decimal" data-action="fx-rate" data-pair="${esc(c + main)}" value="${own[c + main] ?? ''}" placeholder="${market ? `${market} (market)` : 'market rate'}" autocomplete="off" style="max-width:160px"></label>`;
  }).join('');
  return `<div class="card"><h2><span class="h-em">💱</span>Currency</h2>
    <label class="field">Main currency<select class="input" data-action="main-currency" style="max-width:160px">${all.map(c => `<option value="${esc(c)}" ${c === main ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
    <p class="muted small" style="margin:6px 0 0">Net worth on Overview adds up every account in it. Each page still shows one account in its own currency.</p>
    ${rows ? `${rows}<p class="muted small" style="margin:6px 0 0">Leave a rate empty to use today's market rate (checked through your PC). Type one to always use yours.</p>` : ''}
  </div>`;
}

function pairRemote() {
  const paired = !!db.token();
  return `<p>${paired ? 'This device is paired with your PC.' : 'Not paired yet. On the PC open Settings → Pair a phone and scan the second QR code, or paste a pairing link below.'}</p>
    ${paired ? `<div class="toolbar" style="margin:0 0 6px"><button class="btn" data-action="copy-pair-link">Copy pairing link</button></div>
    <p class="muted small" style="margin-top:0">On an iPhone, the Home Screen app doesn't share Safari's storage: copy the link here in Safari, then paste it into the Home Screen app's Settings. Keep it private, it gives access to your data.</p>` : ''}
    <div class="toolbar" style="margin:0"><input class="input" id="tok" placeholder="Pairing link or access token" autocomplete="off" style="flex:1" value=""><button class="btn" data-action="save-token">Pair</button></div>`;
}

interface PairLink { url: string; qr: string; ca_url: string; ca_qr: string }
async function showPairing(root: HTMLElement) {
  try {
    const p: { links: PairLink[] } = await (await db.api('/api/pair')).json();
    const card = $maybe('#pair-card', root);
    if (!card) return;
    const l = p.links[0];
    card.innerHTML = `<h2><span class="h-em">📱</span>Pair a phone</h2>${!l ? '<p>No Wi-Fi/LAN address found on this PC.</p>' : `
      <ol class="steps">
        <li>Connect the phone to the same Wi-Fi as this PC.</li>
        <li><b>Trust your PC (once):</b> scan the first QR and open it in Chrome. It walks you through installing the certificate and turns green when the phone trusts the PC. Without this, Chrome says “This app cannot be installed”.</li>
        <li><b>Pair &amp; install:</b> scan the second QR, open it in Chrome, then <i>⋮ → Install app</i>.</li>
        <li>In Chrome's menu choose <i>Add to Home screen → Install</i>. It works offline and syncs when you are home.</li>
      </ol>
      <p class="muted small"><b>iPhone:</b> open both QR codes in Safari; the setup page has the iPhone steps. Install with <i>Share → Add to Home Screen</i>.</p>
      <div class="qr"><figure><img alt="QR code for the certificate download" src="${l.ca_qr}">1 · Trust (setup)<br><span class="small">${esc(l.ca_url)}</span></figure>
      <figure><img alt="QR code to pair the phone" src="${l.qr}">2 · Open &amp; pair<br><span class="small">${esc(l.url.replace(/#.*/, ''))}</span></figure></div>
      ${p.links.length > 1 ? `<p class="muted small">Other addresses of this PC: ${p.links.slice(1).map(x => esc(x.url.replace(/#.*/, ''))).join(', ')}</p>` : ''}
      <p class="muted small">The QR contains your access token. Anyone with it on your Wi-Fi can read your data, so don't share it.</p>`}`;
  } catch { /* not local after all */ }
}

/** "3 accounts · 2 cards · 48 categories" for the phone's way in to Categories & Accounts. */
function manageSummary() {
  const { accounts, cards, categories } = data(), n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
  return [n(accounts.filter(a => !a.archived).length, 'account'), cards.some(k => !k.archived) ? n(cards.filter(k => !k.archived).length, 'card') : 'add a credit card', n(categories.length, 'category').replace('categorys', 'categories')].join(' · ');
}

defineView('settings', {
  noFab: true,
  html() {
    const s = db.sync, theme = localStorage.getItem('theme') || 'system';
    return `<div class="page-head">${scene('settings', 56)}<h1>Settings</h1>${phoneSync()}</div>
    <a href="#/manage" class="card manage-link phone-only" aria-label="Categories, accounts and credit cards">
      <span class="manage-ico" aria-hidden="true">🗂️</span><span class="grow"><b>Categories, accounts &amp; credit cards</b>
      <span class="muted small">${manageSummary()}</span></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></a>
    <div class="grid cols-2">
      ${pennyCard()}
      <div class="card"><h2><span class="h-em">🔄</span>Sync</h2>
        <div class="rows">
          <div class="row"><span class="grow">Status</span><span id="sync-status">${esc(syncText())}</span></div>
          <div class="row"><span class="grow">Last sync</span><span>${s.lastSync ? dateTime(s.lastSync) : 'never'}</span></div>
          <div class="row"><span class="grow">Unsynced changes</span><span>${s.pending}</span></div>
          <div class="row"><span class="grow">This device</span><span class="muted small">${esc(db.deviceId())}</span></div>
          <div class="row"><span class="grow">App version</span><span>v${esc(VERSION)}</span></div>
          <div class="row"><span class="grow">PC version</span><span id="pc-version" class="muted">…</span></div>
        </div>
        <p id="version-note" class="muted small" hidden>The PC has a newer version. Close and reopen the app to update.</p>
        <div class="actions" style="margin-top:10px"><button class="btn danger left" data-action="reset-local">Reload from PC</button><button class="btn primary" data-action="sync-now">Sync now</button></div>
      </div>
      ${monthCard()}
      ${notificationsCard()}
      <div class="card span-2"><h2><span class="h-em">🪵</span>Logs<span class="spacer"></span>${ui.logs ? '<button class="btn" data-action="logs-refresh">Refresh</button><button class="btn" data-action="logs-copy">Copy</button>' : ''}<button class="btn" data-action="logs-toggle">${ui.logs ? 'Hide' : 'Show logs'}</button></h2>
        ${ui.logs ? `<div id="logs"><h3 class="log-h">PC server <span class="muted small">(sync uploads, tool errors, app errors from every device)</span></h3><pre class="log" id="log-server">Loading…</pre>
        <h3 class="log-h">This device <span class="muted small">(including sync failures that couldn't reach the PC)</span></h3><pre class="log" id="log-device"></pre></div>` : '<p class="muted small" style="margin:0">See what the PC server and this device did, e.g. whether an edit reached the PC.</p>'}
      </div>
      <div class="card"><h2><span class="h-em">🎨</span>Appearance</h2>
        <div class="seg">${THEMES.map(([k, l]) => `<button data-action="theme" data-theme="${k}" class="t-acc ${theme === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <label class="check" style="margin-top:12px"><input type="checkbox" data-action="hide-amounts" ${hideOn() ? 'checked' : ''}> Hide amounts on Overview, on this device <span class="muted small">(shows ฿•••••; the eye on Overview or its <kbd>h</kbd> key switches it too)</span></label>
        <button class="btn" data-action="home-customize" style="margin-top:12px">Customize Overview</button>
        <h2 style="margin-top:20px"><span class="h-em">📁</span>Data</h2>
        <div class="toolbar" style="margin:0"><label class="btn">Import Money Lover CSV<input type="file" accept=".csv,text/csv" data-action="import" hidden></label><button class="btn" data-action="export">Export CSV</button></div>
        <p class="muted small">Import is safe to repeat: rows already imported are skipped.</p>
      </div>
      ${currencyCard()}
      <div class="card span-2" id="pair-card"><h2><span class="h-em">📱</span>${isLocal() ? 'Pair a phone' : 'Pairing'}</h2>${isLocal() ? '<div class="muted">Loading…</div>' : pairRemote()}</div>
      ${isLocal() ? `<div class="card span-2"><h2><span class="h-em">🤖</span>AI access (Claude)</h2>
        <p>Claude can read and edit your finances through the built-in MCP server. In a terminal on this PC:</p>
        <pre class="code">claude mcp add pennylope -- ${esc(binPath)} mcp</pre>
        <p>Or connect over HTTP while the app is running:</p>
        <pre class="code">claude mcp add --transport http pennylope ${esc(location.origin)}/mcp</pre>
        <p class="muted small">Claude Desktop: add <code>{"mcpServers":{"pennylope":{"command":"${esc(binPath)}","args":["mcp"]}}}</code> to its config. Scripts can call the same tools at <code>POST /api/tools/&lt;name&gt;</code>.</p>
      </div>` : ''}
    </div>`;
  },
  async mount(root) {
    if (ui.logs) renderLogs();
    showPcVersion(root);
    showNotifications();
    if (isLocal()) await showPairing(root);
  },
});

onClick('sync-now', () => db.syncNow());
onClick('reset-local', async () => {
  const lost = db.sync.pending ? `\n\n${db.sync.pending} unsynced change(s) on this device will be lost.` : '';
  if (confirm(`Delete this device's local copy and download everything again from the PC?${lost}`)) await db.resetLocal();
});
onChange('main-currency', async el => { await db.put('settings', 'main_currency', { value: el.value }); render(); });
onChange<HTMLInputElement>('fx-rate', async el => {
  const v = parseDecimal(el.value.trim());
  if (el.value.trim() && !(v > 0)) { toast('A rate should be a number above 0'); return; }
  await setOwnRate(el.dataset.pair!, el.value.trim() ? v : null);
  toast(el.value.trim() ? 'Rate saved' : 'Using the market rate');
  render();
});
onChange('week-start', async el => {
  await db.put('settings', 'week_start_day', { value: el.value === '1' ? '1' : '0' });
  render();
});
onChange('month-start', async el => {
  await db.put('settings', 'month_start_day', { value: String(+el.value) });
  ui.month = ui.budgetMonth = thisMonth();
  render();
});

onClick('logs-toggle', () => { ui.logs = !ui.logs; render(); if (ui.logs) renderLogs(); });
onClick('logs-refresh', () => renderLogs());
onClick('logs-copy', () => {
  const text = `PC server\n${$maybe('#log-server')?.textContent || ''}\n\nThis device\n${$maybe('#log-device')?.textContent || ''}`;
  navigator.clipboard?.writeText(text).then(() => toast('Logs copied'), () => toast('Copy failed'));
});

onClick('theme', el => {
  const t = el.dataset.theme as Theme;
  if (t === 'system') { localStorage.removeItem('theme'); delete document.documentElement.dataset.theme; }
  else { localStorage.setItem('theme', t); document.documentElement.dataset.theme = t; }
  render();
});

onClick('save-token', () => {
  const t = tokenFrom($<HTMLInputElement>('#tok').value);
  if (!t) return;
  if (!looksLikeToken(t)) { toast("That doesn't look like a pairing link or token"); return; }
  db.setToken(t);
  db.paired();
  toast('Paired. Syncing with your PC…');
  render();
});
onClick('copy-pair-link', () => {
  const link = `${location.origin}/#pair=${db.token()}`;
  navigator.clipboard?.writeText(link).then(() => toast('Pairing link copied'), () => toast('Copy failed'));
});

onChange<HTMLInputElement>('import', async el => {
  const file = el.files?.[0];
  if (!file) return;
  try {
    toast('Importing…');
    const res: { added: number; skipped: number } = await (await db.api('/api/import', { method: 'POST', body: file })).json();
    toast(`Imported ${res.added} transactions (${res.skipped} already present)`);
    await db.syncNow();
  } catch (err) { toast('Import failed: ' + errMsg(err)); }
  el.value = '';
});
onClick('export', async () => {
  try {
    const blob = await (await db.api('/api/export.csv')).blob();
    const u = URL.createObjectURL(blob), l = document.createElement('a');
    l.href = u; l.download = `pennylope-${today()}.csv`; l.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  } catch (err) { toast('Export needs a connection to the PC: ' + errMsg(err)); }
});
