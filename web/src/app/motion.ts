// Motion: pages rise in when you arrive, bars grow, key numbers count up, and an entry you just added flashes in
// its list. The CSS does the animating (style.css, "motion"); this sets it off. Nothing moves for people who ask
// their system for reduced motion.

/** True when the system asks for reduced motion. */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let token = 0;
let fresh: { id: string; until: number } | null = null;

/** Remember a transaction just saved, so its row flashes when the list next shows it. */
export function markNew(id: string) { fresh = { id, until: Date.now() + 5000 }; }

/** Count a number shown as text ("฿121,819.00", "+฿24,455.00") up from zero, keeping its format. */
function countUp(el: HTMLElement, dur = 700) {
  const text = el.textContent || '', m = text.match(/\d[\d,]*(\.\d+)?/);
  if (!m || m.index === undefined) return;
  const target = parseFloat(m[0].replace(/,/g, ''));
  if (!(target > 0)) return;
  const dec = m[1] ? m[1].length - 1 : 0, grouped = m[0].includes(',');
  const pre = text.slice(0, m.index), post = text.slice(m.index + m[0].length);
  const fmt = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: grouped || v >= 1000 });
  el.textContent = pre + fmt(0) + post;
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / dur), eased = 1 - (1 - k) ** 3;
    el.textContent = k < 1 ? pre + fmt(target * eased) + post : text;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** A page was just opened: let its cards rise in one after another, bars grow and totals count up. */
export function enter(root: HTMLElement) {
  if (calm() || document.hidden) return;
  const my = ++token;
  root.classList.remove('entering');
  void root.offsetWidth; // restart the animations
  root.classList.add('entering');
  root.querySelectorAll<HTMLElement>('.card, .stat').forEach((el, i) => el.style.setProperty('--i', String(Math.min(i, 8))));
  root.querySelectorAll<HTMLElement>('.brief-item').forEach((el, i) => el.style.setProperty('--j', String(i)));
  root.querySelectorAll<SVGElement>('.chart .bar').forEach((el, i) => el.style.setProperty('--b', String(Math.min(i, 60))));
  root.querySelectorAll<HTMLElement>('.stat .value, .donut-mid .num').forEach(el => countUp(el));
  setTimeout(() => { if (my === token) root.classList.remove('entering'); }, 1600);
}

/** The same page was drawn again (new data): show it as it is, without replaying the entrance. */
export function settle(root: HTMLElement) { token++; root.classList.remove('entering'); }

/** Flash the row of a transaction just saved, if this page shows it. */
export function flashNew(root: HTMLElement) {
  if (!fresh || Date.now() > fresh.until || calm()) return;
  const row = root.querySelector<HTMLElement>(`[data-id="${CSS.escape(fresh.id)}"]`);
  if (!row) return;
  fresh = null;
  row.classList.add('flash');
  row.addEventListener('animationend', () => row.classList.remove('flash'), { once: true });
}
