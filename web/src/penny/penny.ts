// The user's Penny: her look and name live in the synced settings row "penny", so every device shows the same Penny.
import * as db from '../data/db.ts';
import { normalize, pennySVG, type Mood, type PennyConfig } from './avatar.ts';

export const penny = (): PennyConfig => normalize(db.get('settings', 'penny')?.value);

/** Penny as an SVG string, in a mood. */
export const ava = (mood: Mood, size: number, bg = 'var(--accent-soft)', label = '') => pennySVG(penny(), { mood, size, bg, label });

export async function setPenny(cfg: Partial<PennyConfig>) {
  await db.put('settings', 'penny', { value: JSON.stringify({ ...penny(), ...cfg }) });
}
