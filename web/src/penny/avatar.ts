// Penny, Pennylope's secretary: a cute avatar drawn from parts the user picks in Settings.
// The choice is stored in the synced settings table (id "penny", value = JSON), so every device shows the same Penny.

export type Mood = 'hello' | 'happy' | 'shocked' | 'noted';
/** [key, label] or, for colours, [key, label, colour, rim colour]. */
type Option = readonly [key: string, label: string, color?: string, rim?: string];

export const OPTIONS = {
  face: [
    ['copper', 'Copper coin', '#EDA56E', '#CF8551'],
    ['gold', 'Gold coin', '#F5CB61', '#D7A73C'],
    ['silver', 'Silver coin', '#DCE1E7', '#AEB7C2'],
    ['rose', 'Rose gold', '#F4B9AA', '#DA9381'],
    ['light', 'Light', '#FFE3CC', '#EBC4A5'],
    ['tan', 'Tan', '#E8B88F', '#CC9970'],
    ['brown', 'Brown', '#B57A55', '#96603F'],
    ['deep', 'Deep', '#7C4C33', '#643A25'],
  ],
  shape: [['oval', 'Oval'], ['round', 'Round'], ['heart', 'Heart'], ['square', 'Soft square']],
  hair: [
    ['espresso', 'Espresso', '#3A2A22'],
    ['black', 'Black', '#1F1E24'],
    ['chestnut', 'Chestnut', '#8A4B2A'],
    ['blonde', 'Blonde', '#E9C27A'],
    ['pink', 'Pink', '#F39AC0'],
    ['lavender', 'Lavender', '#A98BE6'],
    ['mint', 'Mint', '#7FD1B9'],
  ],
  style: [['bun', 'Bun'], ['bob', 'Bob'], ['long', 'Long'], ['pigtails', 'Pigtails'], ['short', 'Short']],
  glasses: [['cateye', 'Cat-eye'], ['round', 'Round'], ['none', 'None']],
  outfit: [
    ['green', 'Green', '#0f8a43'],
    ['blue', 'Blue', '#1c9ad6'],
    ['navy', 'Navy', '#2C3E66'],
    ['plum', 'Plum', '#8E44AD'],
    ['coral', 'Coral', '#E5674A'],
    ['charcoal', 'Charcoal', '#33363A'],
  ],
  accessory: [['pencil', 'Pencil'], ['flower', 'Flower'], ['bow', 'Bow'], ['none', 'None']],
} satisfies Record<string, readonly Option[]>;

export type Part = keyof typeof OPTIONS;
export const PARTS = Object.keys(OPTIONS) as Part[];

export interface PennyConfig extends Record<Part, string> {
  /** Her name. */
  name: string;
  /** What she calls the user. */
  callMe: string;
}

export const DEFAULT: Readonly<PennyConfig> = { name: 'Penny', callMe: 'boss', face: 'copper', shape: 'oval', hair: 'espresso', style: 'bun', glasses: 'cateye', outfit: 'green', accessory: 'pencil' };

const pick = (list: readonly Option[], key: string) => list.find(o => o[0] === key) || list[0];

/** Merge a stored config (JSON or an object) with the defaults, dropping unknown values. */
export function normalize(raw: unknown): PennyConfig {
  let c: Record<string, unknown> = {};
  try { c = typeof raw === 'string' ? JSON.parse(raw) : ((raw as Record<string, unknown>) || {}); } catch { c = {}; }
  const out: PennyConfig = { ...DEFAULT };
  for (const k of PARTS) if ((OPTIONS[k] as readonly Option[]).some(o => o[0] === c[k])) out[k] = c[k] as string;
  for (const k of ['name', 'callMe'] as const) { const v = c[k]; if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, 24); }
  return out;
}

/** A random look (name and nickname are left alone). */
export function random(): Record<Part, string> {
  const r = (list: readonly Option[]) => list[Math.floor(Math.random() * list.length)][0];
  return Object.fromEntries(PARTS.map(k => [k, r(OPTIONS[k])])) as Record<Part, string>;
}

const INK = '#2a2326';

/**
 * Head outlines, drawn to the app logo's proportions: its face is an 11 × 12.5 ellipse, here ×3.18 around
 * (60, 66). Every shape shares that crown (under the fringe) and differs at the jaw.
 */
const TOP = 'M25 66 A35 39.75 0 0 1 95 66';
const HEADS: Record<string, string> = {
  oval: `${TOP} A35 39.75 0 0 1 25 66Z`,
  round: `${TOP} A35 35 0 0 1 25 66Z`,
  heart: `${TOP} C95 86 82 98 71 103.5 C66 106 63 107 60 107 C57 107 54 106 49 103.5 C38 98 25 86 25 66Z`,
  square: `${TOP} L95 82 C95 96 86 104 74 104 H46 C34 104 25 96 25 82Z`,
};
/** The logo's 64-unit drawing space mapped onto Penny's face. */
const LOGO = 'transform="translate(60 66) scale(3.18) translate(-32 -32)"';

export interface AvatarOptions {
  mood?: Mood;
  /** Width and height in px. */
  size?: number;
  /** Background circle colour, e.g. 'var(--accent-soft)'; '' for none. */
  bg?: string;
  /** Read by screen readers; without one the picture is hidden from them. */
  label?: string;
}

/** Her skin and its darker shade, for hands drawn next to her. */
export function skinOf(cfg: unknown): [string, string] {
  const [, , face, rim] = pick(OPTIONS.face, normalize(cfg).face);
  return [face!, rim!];
}

/** Penny as an SVG string. */
export function pennySVG(cfg: unknown, opts: AvatarOptions = {}): string {
  const c = normalize(cfg);
  const mood = opts.mood || 'hello', size = opts.size || 48;
  const [, , face, rim] = pick(OPTIONS.face, c.face);
  const [, , hair] = pick(OPTIONS.hair, c.hair);
  const [, , outfit] = pick(OPTIONS.outfit, c.outfit);
  const small = size < 36;
  const p: string[] = [];
  // a CSS variable can't go in a fill attribute, so theme colours go through style
  if (opts.bg) p.push(opts.bg.startsWith('var(') ? `<circle cx="60" cy="62" r="58" style="fill:${opts.bg}"/>` : `<circle cx="60" cy="62" r="58" fill="${opts.bg}"/>`);

  // hair behind the head
  if (c.style === 'bob') p.push(`<path d="M18 64 C16 34 36 22 60 22 C84 22 104 34 102 64 L104 94 Q104 100 98 100 L22 100 Q16 100 16 94Z" fill="${hair}"/>`);
  if (c.style === 'long') p.push(`<path d="M18 64 C16 34 36 22 60 22 C84 22 104 34 102 64 L106 112 Q106 118 100 118 L20 118 Q14 118 14 112Z" fill="${hair}"/>`);
  if (c.style === 'bun') p.push(`<circle cx="60" cy="20" r="14" fill="${hair}"/>`);
  if (c.style === 'pigtails') p.push(`<circle cx="18" cy="44" r="13" fill="${hair}"/><circle cx="102" cy="44" r="13" fill="${hair}"/>`);

  // accessory behind/at the top of the head
  const accX = c.style === 'bun' ? 60 : 84, accY = c.style === 'bun' ? 16 : 30;
  if (c.accessory === 'pencil') {
    if (c.style === 'bun') p.push(`<path d="M38 6 L84 28" stroke="#FBB315" stroke-width="6" stroke-linecap="round"/><path d="M84 28 L91 31" stroke="${INK}" stroke-width="4" stroke-linecap="round"/><path d="M38 6 L42 8" stroke="#F28C9B" stroke-width="6" stroke-linecap="round"/>`);
    else p.push(`<path d="M74 18 L108 40" stroke="#FBB315" stroke-width="6" stroke-linecap="round"/><path d="M108 40 L113 43" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`);
  }

  // body: tiny shoulders in a blazer
  p.push(`<path d="M28 120 Q30 102 60 100 Q90 102 92 120Z" fill="${outfit}"/><path d="M52 101 L60 110 L68 101Z" fill="#ffffff"/>`);

  // head, in the chosen shape
  const head = HEADS[c.shape] || HEADS.oval;
  p.push(`<path d="M49 92 H71 V108 H49Z" fill="${rim}"/>`); // neck, a shade darker, as in the logo
  p.push(`<path d="${head}" fill="${face}"/>`);

  // fringe: the logo's side-swept one; short hair keeps its fuller crop
  if (c.style === 'short') p.push(`<path d="M22 64 C20 32 38 21 60 21 C82 21 100 32 98 64 C94 51 87 45 78 44 C70 48 58 50 46 46 C36 46 27 52 22 64Z" fill="${hair}"/>`);
  else p.push(`<path ${LOGO} d="M20.6 28.6 C20.6 21.5 25 16.6 32 16.6 C39 16.6 43.4 21.5 43.4 28.6 C39 25.8 35 23 33 19.8 C30.5 24 26 26.8 20.6 28.6Z" fill="${hair}"/>`);

  // eyes (grouped so CSS can make her blink)
  p.push('<g class="eyes">');
  if (mood === 'happy') p.push(`<path d="M40.5 71 Q46 64.5 51.5 71 M68.5 71 Q74 64.5 79.5 71" stroke="${INK}" stroke-width="${small ? 5 : 3.6}" stroke-linecap="round" fill="none"/>`);
  else if (mood === 'shocked') {
    // wide-open eyes: white with a small pupil
    if (small) p.push(`<circle cx="46" cy="69.5" r="5.6" fill="#fff" stroke="${INK}" stroke-width="2.6"/><circle cx="74" cy="69.5" r="5.6" fill="#fff" stroke="${INK}" stroke-width="2.6"/><circle cx="46" cy="69.5" r="2.4" fill="${INK}"/><circle cx="74" cy="69.5" r="2.4" fill="${INK}"/>`);
    else p.push(`<circle cx="46" cy="69.5" r="6.4" fill="#fff" stroke="${INK}" stroke-width="2.2"/><circle cx="74" cy="69.5" r="6.4" fill="#fff" stroke="${INK}" stroke-width="2.2"/><circle cx="46" cy="70" r="2.5" fill="${INK}"/><circle cx="74" cy="70" r="2.5" fill="${INK}"/>`);
  } else {
    const ey = mood === 'noted' ? 71.5 : 69.5, er = small ? 6 : 4.4;
    p.push(`<ellipse cx="46" cy="${ey}" rx="${er}" ry="${er * 1.1}" fill="${INK}"/><ellipse cx="74" cy="${ey}" rx="${er}" ry="${er * 1.1}" fill="${INK}"/>`);
    if (!small) p.push(`<circle cx="47.6" cy="${ey - 1.8}" r="1.5" fill="#fff"/><circle cx="75.6" cy="${ey - 1.8}" r="1.5" fill="#fff"/>`);
  }
  p.push('</g>');
  // raised brows
  if (mood === 'shocked') p.push(`<path d="M38 52 Q44.5 46.5 51 50 M69 50 Q75.5 46.5 82 52" stroke="${hair}" stroke-width="3.5" stroke-linecap="round" fill="none"/>`);

  // glasses
  const gw = small ? 4 : 3;
  if (c.glasses === 'round') p.push(`<g fill="#ffffff" fill-opacity="0.18" stroke="${INK}" stroke-width="${gw}"><circle cx="46" cy="70" r="12"/><circle cx="74" cy="70" r="12"/></g><path d="M58 69 Q60 67 62 69" stroke="${INK}" stroke-width="${gw}" fill="none"/>`);
  if (c.glasses === 'cateye') p.push(`<g fill="#ffffff" fill-opacity="0.18" stroke="${INK}" stroke-width="${gw}" stroke-linejoin="round"><path d="M31 62 Q38 58 47 59 Q58 60 58 70 Q57 81 46 81 Q35 80 31 62Z"/><path d="M89 62 Q82 58 73 59 Q62 60 62 70 Q63 81 74 81 Q85 80 89 62Z"/></g><path d="M58 67 Q60 65 62 67" stroke="${INK}" stroke-width="${gw}" fill="none"/>`);

  // blush + mouth
  p.push(`<ellipse cx="37" cy="84" rx="6" ry="3.6" fill="#FF7E95" opacity="0.5"/><ellipse cx="83" cy="84" rx="6" ry="3.6" fill="#FF7E95" opacity="0.5"/>`);
  if (!small) {
    if (mood === 'happy') p.push(`<path d="M53.5 88 Q60 97 66.5 88Z" fill="${INK}"/>`);
    else if (mood === 'shocked') p.push(`<ellipse cx="60" cy="91.5" rx="3.6" ry="4.6" fill="${INK}"/>`);
    else if (mood === 'noted') p.push(`<path d="M56 91 Q60 94 64 91" stroke="${INK}" stroke-width="3" stroke-linecap="round" fill="none"/>`);
    else p.push(`<path d="M53 89 Q60 95 67 89" stroke="${INK}" stroke-width="3" stroke-linecap="round" fill="none"/>`);
  }

  // accessories in front of the hair
  if (c.accessory === 'flower') p.push(`<g transform="translate(${c.style === 'bun' ? 76 : 86} ${c.style === 'bun' ? 26 : 34})"><circle cx="0" cy="-6" r="5" fill="#FF9EB5"/><circle cx="6" cy="0" r="5" fill="#FF9EB5"/><circle cx="0" cy="6" r="5" fill="#FF9EB5"/><circle cx="-6" cy="0" r="5" fill="#FF9EB5"/><circle cx="0" cy="0" r="3.5" fill="#FBB315"/></g>`);
  if (c.accessory === 'bow') p.push(`<g transform="translate(${accX + (c.style === 'bun' ? 0 : 2)} ${accY + (c.style === 'bun' ? 10 : 2)})"><path d="M0 0 L-12 -7 Q-15 0 -12 7Z M0 0 L12 -7 Q15 0 12 7Z" fill="#E5383B"/><circle cx="0" cy="0" r="3.5" fill="#C42A2D"/></g>`);
  // a "!" beside her head, on the side her pencil or bow isn't
  if (mood === 'shocked' && !small) {
    const ex = c.style === 'bun' ? 106 : 13, lean = c.style === 'bun' ? -1.5 : 1.5;
    p.push(`<path d="M${ex} 10 L${ex + lean} 27" stroke="#E5383B" stroke-width="5" stroke-linecap="round"/><circle cx="${ex + lean * 1.4}" cy="35" r="3" fill="#E5383B"/>`);
  }
  if (mood === 'happy' && !small) p.push(`<path d="M12 22 L14.5 28 L20 30 L14.5 32 L12 38 L9.5 32 L4 30 L9.5 28Z M108 16 L110 21 L115 23 L110 25 L108 30 L106 25 L101 23 L106 21Z" fill="#FBB315"/>`);

  const label = opts.label ? `role="img" aria-label="${String(opts.label).replace(/"/g, '&quot;')}"` : 'aria-hidden="true"';
  return `<svg class="penny" width="${size}" height="${size}" viewBox="0 0 120 120" ${label} style="fill:initial;stroke:none">${p.join('')}</svg>`;
}
