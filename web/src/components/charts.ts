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
  /** What each bar is compared with, drawn as a tick across it: one list per series. */
  ghost?: { name: string; values: number[][] };
  /** A line over the bars (e.g. net), which may go below zero. */
  line?: { name: string; color: string; values: number[] };
  onClick?(i: number): void;
}
export interface LineChartOptions extends AxisOptions {
  name?: string;
  color: string;
  /** May be shorter than labels (a line that stops at today). */
  values: number[];
  /** A second, dashed line to compare with. */
  compare?: { name: string; values: number[] };
}

/** Draws now and again on every resize; returns the function that stops it. */
function responsive(container: HTMLElement, draw: () => void) {
  draw();
  const ro = new ResizeObserver(() => draw());
  ro.observe(container);
  return () => ro.disconnect();
}

/** Grouped vertical bars, with optional compare ticks and a line that may go below zero. */
export function barChart(container: HTMLElement, opts: BarChartOptions) {
  return responsive(container, () => {
    const W = Math.max(280, container.clientWidth || 600), H = W < 500 ? 200 : 240;
    const m = { t: 10, r: 4, b: 26, l: 48 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const n = opts.labels.length, k = opts.series.length;
    const all = [...opts.series.flatMap(s => s.values), ...(opts.ghost?.values.flat() || []), ...(opts.line?.values || [])];
    const max = niceMax(Math.max(0, ...all)), rawLo = Math.min(0, ...all);
    // below zero in quarter steps of the top, so the grid lines stay round numbers
    const lo = rawLo < 0 ? -Math.ceil(-rawLo / (max / 4)) * (max / 4) : 0;
    const Y = (v: number) => m.t + ph - ((v - lo) / (max - lo)) * ph, y0 = Y(0);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.title || 'bar chart' });
    // grid + y ticks
    for (let v = lo; v <= max + 1e-9; v += max / 4) {
      const y = Y(v);
      el('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: Math.abs(v) < 1e-9 ? 'baseline' : 'gridline' }, svg);
      el('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end' }, svg).textContent = opts.short(v);
    }
    const band = pw / n, gap = 2;
    const bw = Math.max(2, Math.min(28, (band * 0.72 - gap * (k - 1)) / k));
    const groupW = bw * k + gap * (k - 1);
    const every = Math.ceil(n / Math.floor(pw / 44));
    const hits: SVGRectElement[] = [];
    opts.labels.forEach((lab, i) => {
      const x0 = m.l + band * i + (band - groupW) / 2;
      opts.series.forEach((s, j) => {
        const v = s.values[i] || 0, x = x0 + j * (bw + gap);
        const h = y0 - Y(v);
        if (h > 0) {
          const y = y0 - h, r = Math.min(4, bw / 2, h);
          // rounded top, square at baseline
          el('path', { d: `M${x},${y0}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${y0}Z`, class: 'bar', style: `fill:${s.color}` }, svg);
        }
        const g = opts.ghost?.values[j]?.[i];
        if (g) el('line', { x1: x - 2, x2: x + bw + 2, y1: Y(g), y2: Y(g), class: 'ghost' }, svg);
      });
      if (i % every === 0) el('text', { x: m.l + band * i + band / 2, y: H - 8, 'text-anchor': 'middle' }, svg).textContent = lab;
      const hit = el('rect', { x: m.l + band * i, y: m.t, width: band, height: ph, class: 'hit', tabindex: 0 }, svg);
      hits.push(hit);
      const show = (cx: number, cy: number) => showTip(cx, cy, opts.tipTitles ? opts.tipTitles[i] : lab, [
        ...opts.series.flatMap((s, j) => [{ color: s.color, value: opts.format(s.values[i] || 0), label: s.name },
          ...(opts.ghost ? [{ value: opts.format(opts.ghost.values[j]?.[i] || 0), label: `${s.name}, ${opts.ghost.name}` }] : [])]),
        ...(opts.line ? [{ color: opts.line.color, value: opts.format(opts.line.values[i] || 0), label: opts.line.name }] : []),
      ]);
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
    if (opts.line) {
      const X = (i: number) => m.l + band * i + band / 2, vs = opts.line.values;
      el('path', { d: vs.map((v, i) => (i ? 'L' : 'M') + X(i) + ',' + Y(v)).join(''), class: 'line', style: `stroke:${opts.line.color}` }, svg);
      vs.forEach((v, i) => el('circle', { cx: X(i), cy: Y(v), r: 3, class: 'dot', style: `fill:${opts.line!.color}` }, svg));
      for (const h of hits) svg.appendChild(h); // keep the hover targets on top of the line
    }
    container.replaceChildren(svg);
  });
}

/** brief: the label when there's little room per bar (an emoji or a word or two). */
export interface WaterfallStep { label: string; brief: string; tip: string; value: number; kind: 'total' | 'up' | 'down' }

/** A balance walk: totals stand on the baseline, changes float from the running balance. */
export function waterfallChart(container: HTMLElement, opts: { title: string; steps: WaterfallStep[]; format(v: number): string; short(v: number): string }) {
  return responsive(container, () => {
    const W = Math.max(280, container.clientWidth || 600), H = W < 500 ? 220 : 250;
    const m = { t: 18, r: 4, b: 30, l: 56 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b, n = opts.steps.length;
    // each step's [low, high]
    let run = 0;
    const spans = opts.steps.map(s => {
      if (s.kind === 'total') { run = s.value; return [Math.min(0, s.value), Math.max(0, s.value)]; }
      const a = run; run += s.value;
      return [Math.min(a, run), Math.max(a, run)];
    });
    const hi = niceMax(Math.max(1, ...spans.map(s => s[1]))), rawLo = Math.min(0, ...spans.map(s => s[0]));
    const lo = rawLo < 0 ? -Math.ceil(-rawLo / (hi / 4)) * (hi / 4) : 0;
    const Y = (v: number) => m.t + ph - ((v - lo) / (hi - lo)) * ph;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.title });
    for (let v = lo; v <= hi + 1e-9; v += hi / 4) {
      el('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: Math.abs(v) < 1e-9 ? 'baseline' : 'gridline' }, svg);
      el('text', { x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, svg).textContent = opts.short(v);
    }
    const band = pw / n, bw = Math.min(56, band * 0.66);
    // narrow (phones): short labels, values rounded to whole thousands, smaller type
    const roomy = band >= 80, tight = band < 56;
    const num = (v: number) => tight ? opts.short(v).replace(/(\d+)\.(\d)k/, (_, a, b) => `${Math.round(+`${a}.${b}`)}k`) : opts.short(v);
    if (tight) svg.classList.add('wf-tight');
    const color = { total: 'var(--accent)', up: 'var(--series-1)', down: 'var(--series-2)' };
    opts.steps.forEach((s, i) => {
      const [a, b] = spans[i], x = m.l + band * i + (band - bw) / 2;
      el('rect', { x, y: Y(b), width: bw, height: Math.max(1, Y(a) - Y(b)), rx: 3, class: 'bar', style: `fill:${color[s.kind]}` }, svg);
      if (i < n - 1) { // dashed connector at the running balance
        const level = s.kind === 'total' ? s.value : (s.value >= 0 ? b : a);
        el('line', { x1: x + bw, x2: x + band, y1: Y(level), y2: Y(level), class: 'connector' }, svg);
      }
      // money out is labelled under its bar: its top is level with the bar before, whose label sits above it
      const under = s.kind === 'down';
      el('text', { x: x + bw / 2, y: under ? Y(a) + 13 : Y(b) - 5, 'text-anchor': 'middle', class: 'wf-val' }, svg).textContent = (s.kind === 'total' ? '' : s.value >= 0 ? '+' : '−') + num(Math.abs(s.value));
      el('text', { x: x + bw / 2, y: H - 10, 'text-anchor': 'middle', class: roomy ? '' : 'wf-brief' }, svg).textContent = roomy ? s.label : s.brief;
      const hit = el('rect', { x: m.l + band * i, y: m.t, width: band, height: ph, class: 'hit', tabindex: 0 }, svg);
      const show = (cx: number, cy: number) => showTip(cx, cy, s.tip, [{ color: color[s.kind], value: opts.format(s.value), label: s.kind === 'total' ? 'balance' : s.value >= 0 ? 'in' : 'out' }]);
      hit.addEventListener('pointermove', e => show(e.clientX, e.clientY));
      hit.addEventListener('pointerleave', hideTip);
      hit.addEventListener('focus', () => { const r = hit.getBoundingClientRect(); show(r.left + r.width / 2, r.top + 20); });
      hit.addEventListener('blur', hideTip);
    });
    container.replaceChildren(svg);
  });
}

/** A tiny trend line for a stat card, as an SVG string. */
export function sparkline(values: number[], color: string, label: string) {
  if (values.length < 2) return '';
  const W = 100, H = 24, lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * W, H - 2 - ((v - lo) / span) * (H - 4)]);
  const zero = lo < 0 && hi > 0 ? `<line x1="0" x2="${W}" y1="${H - 2 - ((0 - lo) / span) * (H - 4)}" y2="${H - 2 - ((0 - lo) / span) * (H - 4)}" class="spark-zero"/>` : '';
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${label.replace(/"/g, '&quot;')}">${zero}<polyline points="${pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ')}" style="stroke:${color}"/></svg>`;
}

/** A single line, e.g. balance over time. */
export function lineChart(container: HTMLElement, opts: LineChartOptions) {
  return responsive(container, () => {
    const W = Math.max(280, container.clientWidth || 600), H = W < 500 ? 180 : 220;
    const m = { t: 10, r: 8, b: 26, l: 56 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b, n = opts.labels.length, cmp = opts.compare?.values || [];
    let lo = Math.min(0, ...opts.values, ...cmp);
    const hi = niceMax(Math.max(...opts.values, ...cmp, 1));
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
    if (cmp.length) el('path', { d: cmp.map((v, i) => (i ? 'L' : 'M') + X(i) + ',' + Y(v)).join(''), class: 'line compare' }, svg);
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
      const has = i < opts.values.length;
      if (has) at(i); else { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); }
      showTip(e.clientX, e.clientY, opts.tipTitles ? opts.tipTitles[i] : opts.labels[i], [
        ...(has ? [{ color: opts.color, value: opts.format(opts.values[i]), label: opts.name || '' }] : []),
        ...(opts.compare && i < cmp.length ? [{ value: opts.format(cmp[i]), label: opts.compare.name }] : []),
      ]);
    });
    hit.addEventListener('pointerleave', () => { hideTip(); cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); });
    container.replaceChildren(svg);
  });
}
