// Pennylope's browser app: entry point. Each page registers itself (views/*), and each feature
// registers the data-action handlers it owns (app/actions.ts).
import { startActions } from './app/actions.ts';
import { startSwipe } from './app/swipe.ts';
import { noteSync, startLogs } from './app/logs.ts';
import { render, route, softRender, startRouter } from './app/router.ts';
import { startDateFields } from './components/date-field.ts';
import { startAutoEnhance } from './components/dropdown.ts';
import { sheet } from './components/sheet.ts';
import { renderSync } from './components/sync-indicator.ts';
import { toast } from './components/toast.ts';
import * as db from './data/db.ts';
import { txEditor } from './editors/transaction.ts';
import { focusQuick } from './components/quick-add.ts';
import { startPrivacy, toggleAmounts } from './components/privacy.ts';
import { $, isLocal, isTyping } from './lib/dom.ts';
import { loadBinPath } from './views/settings.ts';
import { markRecapSeen } from './penny/recap.ts';
import { openStatement } from './state/ui.ts';
import './views/dashboard.ts';
import './views/transactions.ts';
import './views/reports.ts';
import './views/budgets.ts';
import './views/manage.ts';

startPrivacy();
startSwipe();
startLogs();
startActions();
startRouter();
startAutoEnhance();
startDateFields();

$('#fab').addEventListener('click', () => txEditor());
document.addEventListener('keydown', e => {
  const t = e.target as Element;
  // breakdown bars, donut slices and legend rows, and account rows act as buttons (a slice is SVG: no .click())
  if ((e.key === 'Enter' || e.key === ' ') && t.matches?.('.cbar, .acc-row, .dl-row.link, .slice.link, .goal-row, .goal-hist .row')) { e.preventDefault(); t.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  // n: new transaction
  if (e.key === 'n' && !e.ctrlKey && !e.metaKey && !isTyping() && !sheet().open) { e.preventDefault(); txEditor(); }
  // /, on Overview: type in Quick add
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping() && !sheet().open && route() === '' && document.querySelector('#quick-in')) { e.preventDefault(); focusQuick(); }
  // h, on Overview: hide or show its amounts
  if (e.key === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping() && !sheet().open && route() === '') { e.preventDefault(); toggleAmounts(); }
});

// Home-screen shortcuts (long-press the app icon) and the log reminder: #/?quick and #/transactions?new;
// the month and year recap notifications: #/reports?month=YYYY-MM and #/reports?year=YYYY
function shortcut() {
  const st = location.hash.match(/^#\/reports\?(month|year)=(\d{4}(?:-\d{2})?)$/);
  if (st) {
    history.replaceState(null, '', location.pathname + '#/reports');
    markRecapSeen(`recap:${st[2]}`);
    openStatement(st[1] as 'month' | 'year', st[2]);
    return;
  }
  const ask = location.hash.match(/\?(quick|new)$/)?.[1];
  if (!ask) return;
  history.replaceState(null, '', location.pathname + location.hash.replace(/\?(quick|new)$/, ''));
  if (ask === 'new') txEditor();
  else setTimeout(focusQuick, 100);
}

(async function boot() {
  // a pairing link from the PC's QR code: #pair=<token>
  const m = location.hash.match(/^#pair=([\w-]+)/);
  if (m) { db.setToken(m[1]); history.replaceState(null, '', location.pathname + '#/'); }
  await db.open();
  db.onChange(kind => { if (kind === 'sync') { renderSync(); noteSync(); } else softRender(); });
  render();
  shortcut();
  addEventListener('hashchange', shortcut); // a notification tapped while the app is open
  db.startAutoSync();
  if (m) setTimeout(() => toast('Paired with your PC ✓'), 300);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || isLocal())) navigator.serviceWorker.register('/sw.js').catch(() => {});
  loadBinPath();
})();
