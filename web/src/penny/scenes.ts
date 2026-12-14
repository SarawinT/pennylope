// Penny at work: a small picture of her doing what each page or editor is for (filing a note, poring over a
// chart, feeding the piggy bank…). She stands a little to the left; her prop sits in front of her on the right.
// The moving parts carry sc-* classes that style.css animates, only when the system allows motion.
import { pennySVG, skinOf, type Mood } from './avatar.ts';

export type Scene =
  | 'home' | 'transactions' | 'add' | 'transfer' | 'reports' | 'budgets'
  | 'budget' | 'goal' | 'manage' | 'category' | 'account' | 'settings';

const INK = '#2a2326';
const GOLD = '#FBB315', GOLD_DK = '#C98A0B';

const coin = (cx: number, cy: number, r = 6, cls = '') =>
  `<g class="${cls}"><circle cx="${cx}" cy="${cy}" r="${r}" fill="${GOLD}" stroke="${GOLD_DK}" stroke-width="1.6"/><circle cx="${cx}" cy="${cy}" r="${(r * 0.5).toFixed(1)}" fill="none" stroke="${GOLD_DK}" stroke-width="1.2"/></g>`;

/** A pencil whose tip is at (x, y), pointing down-left. */
const pencil = (x: number, y: number, cls = '') =>
  `<g class="${cls}" transform="translate(${x} ${y})"><path d="M2 -2 L20 -18" stroke="${GOLD}" stroke-width="6" stroke-linecap="round"/><path d="M20 -18 L23 -21" stroke="#F28C9B" stroke-width="6" stroke-linecap="round"/><path d="M0 0 L3 -3" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/></g>`;

/** A cog with n teeth. */
function gear(cx: number, cy: number, r: number, n: number, fill: string, cls: string) {
  const pts: string[] = [], ri = r * 0.76;
  for (let i = 0; i < n * 4; i++) {
    const a = (i / (n * 4)) * Math.PI * 2, rr = i % 4 < 2 ? r : ri;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`);
  }
  return `<g class="${cls}"><polygon points="${pts.join(' ')}" fill="${fill}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/><circle cx="${cx}" cy="${cy}" r="${(r * 0.3).toFixed(1)}" fill="#fff" stroke="${INK}" stroke-width="2"/></g>`;
}

/** What she holds, and how she looks while she does it. */
function prop(kind: Scene, hand: (x: number, y: number, cls?: string) => string): { mood: Mood; art: string } {
  switch (kind) {
    case 'home': // morning: a mug of coffee, steam curling up, and a wave
      return { mood: 'hello', art: `
        <g class="sc-steam"><path d="M86 70 q-4 -6 0 -11 q4 -5 0 -11" stroke="#b9c4bd" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M96 70 q-4 -6 0 -11 q4 -5 0 -11" stroke="#b9c4bd" stroke-width="2.6" fill="none" stroke-linecap="round"/></g>
        <path d="M104 84 q11 0 11 9 q0 9 -11 9" stroke="${INK}" stroke-width="3" fill="none"/>
        <path d="M76 76 h30 v26 q0 12 -12 12 h-6 q-12 0 -12 -12z" fill="#fff" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M80 86 h22" stroke="#14a050" stroke-width="5" stroke-linecap="round"/>
        ${hand(78, 104)}${hand(104, 104)}` };
    case 'transactions': // an open ledger, a tick appearing on the next line
      return { mood: 'noted', art: `
        <path d="M64 86 q12 -5 25 0 v30 q-13 -5 -25 0z" fill="#fff" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M89 86 q13 -5 25 0 v30 q-12 -5 -25 0z" fill="#fff" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
        <g stroke="#c9d3cc" stroke-width="2" stroke-linecap="round"><path d="M69 94 h15 M69 101 h15 M69 108 h11 M94 94 h15 M94 101 h15"/></g>
        <path class="sc-check" pathLength="1" d="M95 108 l4 4 l9 -9" stroke="#14a050" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
        ${hand(64, 113)}${hand(114, 113)}` };
    case 'add': // jotting the new entry on her notepad
      return { mood: 'noted', art: `
        <rect x="70" y="72" width="38" height="46" rx="4" fill="#fff" stroke="${INK}" stroke-width="2.6"/>
        <rect x="70" y="72" width="38" height="9" rx="3" fill="#14a050" stroke="${INK}" stroke-width="2.6"/>
        <g stroke="#c9d3cc" stroke-width="2" stroke-linecap="round"><path d="M76 89 h26 M76 96 h26"/></g>
        <path class="sc-scribble" pathLength="1" d="M76 104 q3 -4 6 0 t6 0 t6 0 t6 0" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>
        ${hand(72, 114)}
        <g class="sc-pencil">${pencil(100, 104)}${hand(108, 94)}</g>` };
    case 'transfer': // a coin hops from one wallet to the other
      return { mood: 'hello', art: `
        <rect x="64" y="96" width="24" height="18" rx="4" fill="#1c9ad6" stroke="${INK}" stroke-width="2.4"/>
        <rect x="94" y="96" width="24" height="18" rx="4" fill="#14a050" stroke="${INK}" stroke-width="2.4"/>
        <path d="M64 102 h24 M94 102 h24" stroke="${INK}" stroke-width="2"/>
        ${coin(76, 90, 6, 'sc-hop')}
        <path d="M80 80 q14 -12 26 0" stroke="#9aa39d" stroke-width="2" fill="none" stroke-dasharray="3 4" stroke-linecap="round"/>
        <path d="M104 77 l3 4 l-5 1" stroke="#9aa39d" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` };
    case 'reports': // her magnifying glass passing over a chart
      return { mood: 'noted', art: `
        <rect x="66" y="70" width="48" height="44" rx="5" fill="#fff" stroke="${INK}" stroke-width="2.6"/>
        <g class="sc-bars"><rect x="73" y="94" width="7" height="14" rx="1.5" fill="#1c9ad6"/><rect x="84" y="84" width="7" height="24" rx="1.5" fill="#14a050"/><rect x="95" y="90" width="7" height="18" rx="1.5" fill="#E5674A"/><rect x="106" y="78" width="4" height="30" rx="1.5" fill="#FBB315"/></g>
        <g class="sc-glass"><path d="M95 98 l12 13" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><circle cx="88" cy="90" r="10" fill="#ffffff" fill-opacity="0.35" stroke="${INK}" stroke-width="3"/>${hand(108, 112)}</g>` };
    case 'budgets': // feeding the piggy bank
      return { mood: 'happy', art: `
        ${coin(92, 70, 6, 'sc-drop')}
        <path d="M70 100 q0 -18 22 -18 q20 0 22 16 l4 1 v8 l-5 1 q-2 6 -8 9 v4 h-6 v-3 h-12 v3 h-6 v-5 q-11 -5 -11 -16z" fill="#F7A8C0" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M86 86 h12" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
        <circle cx="106" cy="96" r="1.8" fill="${INK}"/><path d="M78 86 l-3 -7 l8 3" fill="#F7A8C0" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        ${hand(70, 108)}` };
    case 'budget': // tapping out a limit on her calculator
      return { mood: 'noted', art: `
        <rect x="74" y="72" width="36" height="46" rx="5" fill="#33363A" stroke="${INK}" stroke-width="2.4"/>
        <rect x="79" y="77" width="26" height="10" rx="2" fill="#bfe8cd"/>
        <g fill="#8a9089">${[0, 1, 2].flatMap(r => [0, 1, 2].map(c => `<rect class="${r === 1 && c === 2 ? 'sc-key' : ''}" x="${79 + c * 9.2}" y="${92 + r * 8.4}" width="7" height="6" rx="1.5"/>`)).join('')}</g>
        ${hand(74, 112)}<g class="sc-tap">${hand(104, 100)}</g>` };
    case 'goal': // a flag planted on her coin stack
      return { mood: 'happy', art: `
        <path d="M98 66 v44" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
        <path class="sc-flag" d="M99 67 h20 l-6 7 l6 7 h-20z" fill="#14a050" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        <g><ellipse cx="96" cy="114" rx="16" ry="4.5" fill="${GOLD_DK}" stroke="${INK}" stroke-width="2"/><ellipse cx="96" cy="108" rx="16" ry="4.5" fill="${GOLD}" stroke="${INK}" stroke-width="2"/></g>
        ${hand(80, 110)}` };
    case 'manage': // a filing cabinet, the top drawer sliding out
      return { mood: 'noted', art: `
        <rect x="74" y="70" width="40" height="48" rx="4" fill="#DCE1E7" stroke="${INK}" stroke-width="2.6"/>
        <path d="M74 94 h40" stroke="${INK}" stroke-width="2.2"/><path d="M89 104 h10" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
        <g class="sc-drawer"><path d="M79 73 v-6 h6 v6 M88 73 v-8 h6 v8 M97 73 v-5 h6 v5" fill="#F5CB61" stroke="${INK}" stroke-width="1.6"/><rect x="72" y="73" width="44" height="18" rx="3" fill="#eef1f4" stroke="${INK}" stroke-width="2.4"/><path d="M89 82 h10" stroke="${INK}" stroke-width="3" stroke-linecap="round"/></g>
        ${hand(74, 112)}` };
    case 'category': // a label tag, swinging on its string
      return { mood: 'noted', art: `
        <path d="M84 72 q6 4 10 10" stroke="${INK}" stroke-width="2" fill="none"/>
        <g class="sc-swing"><path d="M90 80 h20 a4 4 0 0 1 4 4 v26 a4 4 0 0 1 -4 4 h-20 a4 4 0 0 1 -4 -4 v-26z" fill="#F5CB61" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/><circle cx="96" cy="88" r="2.6" fill="#fff" stroke="${INK}" stroke-width="1.8"/><path d="M93 100 h16 M93 106 h11" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/></g>
        ${hand(82, 74)}` };
    case 'account': // a card going into the wallet
      return { mood: 'hello', art: `
        <rect class="sc-card" x="80" y="78" width="30" height="20" rx="3" fill="#1c9ad6" stroke="${INK}" stroke-width="2.2"/>
        <path d="M70 90 h42 a4 4 0 0 1 4 4 v20 a4 4 0 0 1 -4 4 h-38 a4 4 0 0 1 -4 -4z" fill="#14a050" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
        <rect x="100" y="100" width="16" height="10" rx="3" fill="#0f8a43" stroke="${INK}" stroke-width="2"/><circle cx="106" cy="105" r="2" fill="${GOLD}"/>
        ${hand(70, 112)}` };
    case 'settings': // two cogs turning
      return { mood: 'hello', art: `
        ${gear(92, 88, 15, 8, '#DCE1E7', 'sc-cw')}${gear(110, 108, 10, 6, GOLD, 'sc-ccw')}
        ${hand(76, 104)}` };
  }
}

/** Penny doing the job of a page or editor, as an SVG string. Decorative: the page's heading says what it is. */
export function sceneSVG(cfg: unknown, kind: Scene, size: number): string {
  const [skin, rim] = skinOf(cfg);
  const hand = (x: number, y: number, cls = '') => `<circle class="${cls}" cx="${x}" cy="${y}" r="5.5" fill="${skin}" stroke="${rim}" stroke-width="1.8"/>`;
  const { mood, art } = prop(kind, hand);
  const her = pennySVG(cfg, { mood, size: 120, bg: '' }).replace('width="120" height="120"', 'x="-6" y="10" width="104" height="104"');
  return `<svg class="scene sc-${kind}" width="${size}" height="${size}" viewBox="0 0 120 120" aria-hidden="true" style="fill:initial;stroke:none;overflow:visible">` +
    `<circle cx="60" cy="62" r="58" style="fill:var(--accent-soft)"/>${her}${art}</svg>`;
}
