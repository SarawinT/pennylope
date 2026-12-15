// Pages and rendering. The URL hash picks the page (#/reports); each page is a View that returns its
// HTML and then wires up anything that needs the DOM (charts). Data changes re-render the current page.
import { $, $$, isTyping } from '../lib/dom.ts';
import { hideTip } from '../components/charts.ts';
import { renderSync } from '../components/sync-indicator.ts';
import { sheet } from '../components/sheet.ts';
import { ava } from '../penny/penny.ts';
import { thisMonth } from '../state/month.ts';
import { ui } from '../state/ui.ts';
import { enter, flashNew, settle } from './motion.ts';

export interface View {
  html(): string;
  mount?(root: HTMLElement): unknown;
  /** Hide the add button on this page. */
  noFab?: boolean;
}

const views = new Map<string, View>();
/** Register a page; '' is Overview, the default. */
export function defineView(route: string, view: View) { views.set(route, view); }

export const route = () => location.hash.replace(/^#\/?/, '').split('?')[0] || '';

let lastRoute: string | null = null;
let stale = false;

export function render() {
  hideTip();
  ui.cleanup.forEach(f => f());
  ui.cleanup = [];
  if (!ui.month) ui.month = ui.budgetMonth = thisMonth();
  const r = route();
  if (r !== 'settings') ui.pennyDraft = null; // leaving Settings discards an unsaved Penny
  const view = views.get(r) || views.get('')!;
  // a nav link can stand for several routes (data-route="budgets goals")
  $$<HTMLAnchorElement>('.nav a').forEach(a => a.classList.toggle('active', (a.dataset.route || '').split(' ').map(x => (x === 'dashboard' ? '' : x)).includes(r)));
  const main = $('#view');
  let y = r === lastRoute ? scrollY : 0;
  // back from Transactions (its Back button or the browser's) to the page that opened it: same place on the page
  if (r !== 'transactions' && ui.back) {
    if (lastRoute === 'transactions' && ui.back.route === r) y = ui.back.y;
    ui.back = null;
  }
  $('#fab').hidden = !!view.noFab;
  main.innerHTML = view.html();
  view.mount?.(main);
  if (r !== lastRoute) enter(main); // a page you've just opened rises in; a data refresh doesn't move
  else settle(main);
  flashNew(main);
  $('#brand-ava').innerHTML = ava('hello', 34, 'var(--accent-soft)');
  scrollTo(0, y);
  lastRoute = r;
  renderSync();
}

/** Re-render for a data change, unless the user is busy in a field or the sheet; then once they're done. */
export function softRender() {
  const a = document.activeElement;
  if (sheet().open || (a?.closest('#view') && isTyping(a))) { stale = true; return; }
  render();
}

export function startRouter() {
  addEventListener('hashchange', render);
  document.addEventListener('focusout', () => setTimeout(() => { if (stale) { stale = false; softRender(); } }, 50));
  sheet().addEventListener('close', () => { if (stale) { stale = false; render(); } });
}
