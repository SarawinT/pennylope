// Phones: swipe left or right on a page to go to the next or previous tab of the bottom bar. The page follows the
// finger a little while you swipe. A swipe that starts on something with its own sideways gesture (a chart, a
// table or strip that scrolls sideways, a field) or near the screen's edge (the system's back gesture) is left alone.
import { sheet } from '../components/sheet.ts';
import { calm } from './motion.ts';
import { route } from './router.ts';

const phone = () => matchMedia('(max-width: 899px)').matches;
/** The bottom bar's pages in order, as their routes ('' = Home). */
const tabs = () => [...document.querySelectorAll<HTMLAnchorElement>('.nav a:not(.desktop-only)')].map(a => (a.getAttribute('href') || '#/').replace(/^#\/?/, ''));
/** The tab a page belongs to (Goals sits under Budgets). */
const tabOf = (r: string) => (r === 'goals' ? 'budgets' : r);

const OWN_GESTURE = '.chart, .donut-fig, input, textarea, select, [contenteditable], .dd-pop, [data-noswipe]';
function scrollsSideways(el: Element | null) {
  for (; el && el !== document.body; el = el.parentElement) {
    const o = getComputedStyle(el).overflowX;
    if ((o === 'auto' || o === 'scroll') && el.scrollWidth > el.clientWidth + 2) return true;
  }
  return false;
}

export function startSwipe() {
  const main = document.getElementById('view')!;
  let x0 = 0, y0 = 0, t0 = 0, dx = 0, mode: 'idle' | 'maybe' | 'swipe' | 'off' = 'idle';
  const reset = (animate: boolean) => {
    main.style.transition = animate ? 'transform .18s ease-out, opacity .18s ease-out' : '';
    main.style.transform = ''; main.style.opacity = '';
  };

  main.addEventListener('touchstart', e => {
    mode = 'off';
    if (!phone() || e.touches.length !== 1 || sheet().open || document.querySelector('dialog[open]')) return;
    const t = e.touches[0], w = innerWidth;
    if (t.clientX < 24 || t.clientX > w - 24) return; // the system's edge gestures
    const el = e.target as Element;
    if (el.closest(OWN_GESTURE) || scrollsSideways(el)) return;
    if (!tabs().includes(tabOf(route()))) return; // pages off the bar (Categories & Accounts)
    x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); dx = 0; mode = 'maybe';
  }, { passive: true });

  main.addEventListener('touchmove', e => {
    if (mode === 'off' || mode === 'idle') return;
    const t = e.touches[0], mx = t.clientX - x0, my = t.clientY - y0;
    if (mode === 'maybe') {
      if (Math.abs(mx) < 12 && Math.abs(my) < 12) return;
      // sideways enough to be a swipe; otherwise it's a scroll and stays one
      mode = Math.abs(mx) > Math.abs(my) * 1.5 ? 'swipe' : 'off';
      if (mode === 'off') return;
    }
    dx = mx;
    if (calm()) return;
    const list = tabs(), i = list.indexOf(tabOf(route())), edge = (dx > 0 && i === 0) || (dx < 0 && i === list.length - 1);
    const shift = dx * (edge ? 0.12 : 0.35); // no page that way: it barely moves
    main.style.transition = '';
    main.style.transform = `translateX(${shift}px)`;
    main.style.opacity = String(1 - Math.min(0.35, Math.abs(shift) / 400));
  }, { passive: true });

  const end = () => {
    const was = mode;
    mode = 'idle';
    if (was !== 'swipe') return;
    const list = tabs(), i = list.indexOf(tabOf(route())), fast = Date.now() - t0 < 300;
    const to = Math.abs(dx) > Math.min(110, innerWidth * 0.28) || (fast && Math.abs(dx) > 50) ? (dx < 0 ? i + 1 : i - 1) : i;
    if (to === i || to < 0 || to >= list.length) { reset(true); return; }
    reset(false);
    // the new page slides in from the side it was swiped from
    if (!calm()) {
      main.classList.remove('swipe-in-next', 'swipe-in-prev');
      void main.offsetWidth;
      main.classList.add(to > i ? 'swipe-in-next' : 'swipe-in-prev');
      setTimeout(() => main.classList.remove('swipe-in-next', 'swipe-in-prev'), 300);
    }
    location.hash = '#/' + list[to];
  };
  main.addEventListener('touchend', end);
  main.addEventListener('touchcancel', () => { mode = 'idle'; reset(true); });
}
