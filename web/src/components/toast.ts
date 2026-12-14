// The short message at the bottom of the screen, optionally with an action (Undo) and Penny's face.
import { $ } from '../lib/dom.ts';
import { ava } from '../penny/penny.ts';
import type { Mood } from '../penny/avatar.ts';

let timer: ReturnType<typeof setTimeout> | undefined;

export interface ToastAction { label: string; run(): unknown }

export function toast(msg: string, action?: ToastAction | null, mood?: Mood) {
  const t = $('#toast');
  t.replaceChildren(document.createTextNode(msg));
  // a Penny toast: her face in front of what she filed
  if (mood) { const s = document.createElement('span'); s.className = 'toast-ava'; s.innerHTML = ava(mood, 28, ''); t.prepend(s); }
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = () => { t.hidden = true; action.run(); }; t.appendChild(b); }
  t.hidden = false;
  t.classList.remove('pop');
  void t.offsetWidth; // restart the pop-in for back-to-back toasts
  t.classList.add('pop');
  clearTimeout(timer);
  timer = setTimeout(() => { t.hidden = true; }, action ? 6000 : 2500);
}

/** The message of an error of any kind. */
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
