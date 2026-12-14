// Small SVG chart helpers. Labels are inserted with textContent (never innerHTML).
// Colours are CSS var() strings so light/dark themes swap automatically.
import { $ } from '../lib/dom.ts';

const NS = 'http://www.w3.org/2000/svg';
const tip = () => $('#tooltip');

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number> = {}, parent?: Element): SVGElementTagNameMap[K] {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (parent) parent.appendChild(n);
  return n;
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

export interface TipRow { color?: string; value: string; label: string }

export function showTip(x: number, y: number, title: string, rows: TipRow[]) {
  const t = tip();
  t.replaceChildren();
  const h = document.createElement('div'); h.className = 'tt-title'; h.textContent = title; t.appendChild(h);
  for (const r of rows) {
    const row = document.createElement('div'); row.className = 'tt-row';
    if (r.color) { const k = document.createElement('span'); k.className = 'tt-key'; k.style.background = r.color; row.appendChild(k); }
    const b = document.createElement('b'); b.textContent = r.value; row.appendChild(b);
    const s = document.createElement('span'); s.className = 'muted'; s.textContent = r.label; row.appendChild(s);
    t.appendChild(row);
  }
  t.hidden = false;
  const w = t.offsetWidth, hgt = t.offsetHeight;
  let left = x + 14, top = y - hgt - 10;
  if (left + w > innerWidth - 8) left = x - w - 14;
  if (top < 8) top = y + 16;
  t.style.left = Math.max(8, left) + 'px';
  t.style.top = top + 'px';
}
export function hideTip() { tip().hidden = true; }

interface AxisOptions {
  title?: string;
  labels: string[];
  /** Tooltip titles, one per label (default: the label). */
  tipTitles?: string[];
  format(v: number): string;
  short(v: number): string;
}
export interface BarChartOptions extends AxisOptions {
  series: { name: string; color: string; values: number[] }[];
  onClick?(i: number): void;
}
export interface LineChartOptions extends AxisOptions {
  name?: string;
  color: string;
  values: number[];
}

/** Draws now and again on every resize; returns the function that stops it. */
function responsive(container: HTMLElement, draw: () => void) {
  draw();
  const ro = new ResizeObserver(() => draw());
  ro.observe(container);
  return () => ro.disconnect();
}

/** Grouped vertical bars. */
export function barChart(container: HTMLElement, opts: BarChartOptions) {
  return responsive(container, () => {
    const W = Math.max(280, container.clientWidth || 600), H = W < 500 ? 200 : 240;
    const m = { t: 10, r: 4, b: 26, l: 48 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const n = opts.labels.length, k = opts.series.length;
    const max = niceMax(Math.max(0, ...opts.series.flatMap(s => s.values)));
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.title || 'bar chart' });
    // grid + y ticks
    for (let i = 0; i <= 4; i++) {
      const v = (max / 4) * i, y = m.t + ph - (v / max) * ph;
      el('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: i === 0 ? 'baseline' : 'gridline' }, svg);
      el('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end' }, svg).textContent = opts.short(v);
    }
    const band = pw / n, gap = 2;
    const bw = Math.max(2, Math.min(28, (band * 0.72 - gap * (k - 1)) / k));
    const groupW = bw * k + gap * (k - 1);
    const every = Math.ceil(n / Math.floor(pw / 44));
    opts.labels.forEach((lab, i) => {
      const x0 = m.l + band * i + (band - groupW) / 2;
      opts.series.forEach((s, j) => {
        const v = s.values[i] || 0;
        const h = (v / max) * ph;
        if (h <= 0) return;
        const x = x0 + j * (bw + gap), y = m.t + ph - h, r = Math.min(4, bw / 2, h);
        // rounded top, square at baseline
        el('path', { d: `M${x},${m.t + ph}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${m.t + ph}Z`, class: 'bar', style: `fill:${s.color}` }, svg);
      });
      if (i % every === 0) el('text', { x: m.l + band * i + band / 2, y: H - 8, 'text-anchor': 'middle' }, svg).textContent = lab;
      const hit = el('rect', { x: m.l + band * i, y: m.t, width: band, height: ph, class: 'hit', tabindex: 0 }, svg);
      const show = (cx: number, cy: number) => showTip(cx, cy, opts.tipTitles ? opts.tipTitles[i] : lab,
        opts.series.map(s => ({ color: s.color, value: opts.format(s.values[i] || 0), label: s.name })));
      hit.addEventListener('pointermove', e => show(e.clientX, e.clientY));
      hit.addEventListener('pointerleave', hideTip);
      hit.addEventListener('focus', () => { const b = hit.getBoundingClientRect(); show(b.left + b.width / 2, b.top + 20); });
      hit.addEventListener('blur', hideTip);
      if (opts.onClick) {
        const onClick = opts.onClick;
        hit.style.cursor = 'pointer';
        hit.addEventListener('click', () => { hideTip(); onClick(i); });
      }
    });
    container.replaceChildren(svg);
  });
}

/** A single line, e.g. balance over time. */
export function lineChart(container: HTMLElement, opts: LineChartOptions) {
  return responsive(container, () => {
    const W = Math.max(280, container.clientWidth || 600), H = W < 500 ? 180 : 220;
    const m = { t: 10, r: 8, b: 26, l: 56 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b, n = opts.values.length;
    let lo = Math.min(0, ...opts.values);
    const hi = niceMax(Math.max(...opts.values, 1));
    if (lo < 0) lo = -niceMax(-lo);
    const X = (i: number) => m.l + (n <= 1 ? pw / 2 : (i / (n - 1)) * pw);
    const Y = (v: number) => m.t + ph - ((v - lo) / (hi - lo)) * ph;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.title || 'line chart' });
    for (let i = 0; i <= 4; i++) {
      const v = lo + ((hi - lo) / 4) * i, y = Y(v);
      el('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: v === 0 ? 'baseline' : 'gridline' }, svg);
      el('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end' }, svg).textContent = opts.short(v);
    }
    const every = Math.ceil(n / Math.floor(pw / 52));
    opts.labels.forEach((l, i) => { if (i % every === 0) el('text', { x: X(i), y: H - 8, 'text-anchor': 'middle' }, svg).textContent = l; });
    el('path', { d: opts.values.map((v, i) => (i ? 'L' : 'M') + X(i) + ',' + Y(v)).join(''), class: 'line', pathLength: 1, style: `stroke:${opts.color}` }, svg);
    const cross = el('line', { y1: m.t, y2: m.t + ph, class: 'baseline', visibility: 'hidden' }, svg);
    const dot = el('circle', { r: 4.5, class: 'dot', style: `fill:${opts.color}`, visibility: 'hidden' }, svg);
    const hit = el('rect', { x: m.l, y: m.t, width: pw, height: ph, class: 'hit', tabindex: 0 }, svg);
    const at = (i: number) => {
      cross.setAttribute('x1', String(X(i))); cross.setAttribute('x2', String(X(i))); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', String(X(i))); dot.setAttribute('cy', String(Y(opts.values[i]))); dot.setAttribute('visibility', 'visible');
    };
    hit.addEventListener('pointermove', e => {
      const b = svg.getBoundingClientRect(), sx = (e.clientX - b.left) * (W / b.width);
      const i = Math.max(0, Math.min(n - 1, Math.round(((sx - m.l) / pw) * (n - 1))));
      at(i);
      showTip(e.clientX, e.clientY, opts.tipTitles ? opts.tipTitles[i] : opts.labels[i], [{ color: opts.color, value: opts.format(opts.values[i]), label: opts.name || '' }]);
    });
    hit.addEventListener('pointerleave', () => { hideTip(); cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); });
    container.replaceChildren(svg);
  });
}
