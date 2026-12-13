// Live "= 20" next to an amount field; Enter or leaving the field fills in the result.
// On touch screens a calculator keypad, docked at the bottom of the screen like a keyboard,
// replaces the system keyboard.
import { calc, hasOp, TRAIL_OP } from '../lib/calc.ts';

// Rows of four, top to bottom; the tall › (done) key fills the right column of the last two rows.
const KEYS = ['C', '÷', '×', '⌫', '7', '8', '9', '−', '4', '5', '6', '+', '1', '2', '3', '0', '000', '.', '>'];
const NAMES: Record<string, string> = { '÷': 'divide', '×': 'times', '−': 'minus', '+': 'plus', '⌫': 'delete', 'C': 'clear', '>': 'done' };
const OPS = '÷×−+';
const BACKSPACE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="bs-shape" d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7z"/><path class="bs-x" d="m11 9 6 6m0-6-6 6"/></svg>';
const DONE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const label = (k: string) => k === '⌫' ? BACKSPACE : k === '>' ? DONE : k;
const cls = (k: string) => OPS.includes(k) || k === 'C' || k === '⌫' ? 'fn' : k === '>' ? 'go' : '';

export function calcInput(input: HTMLInputElement) {
  const host = input.closest('.amount-wrap, .field') || input.parentElement!;
  host.classList.add('calc-host');
  const out = document.createElement('span');
  out.className = 'calc-out';
  out.setAttribute('aria-live', 'polite');
  host.append(out);
  const show = () => {
    const r = calc(input.value);
    out.textContent = hasOp(input.value) && !isNaN(r) ? '= ' + r.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '';
  };
  const settle = () => {
    const r = calc(input.value);
    if (hasOp(input.value) && !isNaN(r)) { input.value = String(r); input.dispatchEvent(new Event('input', { bubbles: true })); }
    show();
  };
  input.addEventListener('input', show);
  input.addEventListener('blur', settle);
  input.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === '=') && hasOp(input.value)) { e.preventDefault(); settle(); } });
  if (!matchMedia('(pointer: coarse)').matches) return;

  input.inputMode = 'none'; // no system keyboard: the keypad below types instead
  const pad = document.createElement('div');
  pad.className = 'calc-pad';
  pad.hidden = true;
  pad.innerHTML = KEYS.map(k => `<button type="button" tabindex="-1" data-k="${k}" class="${cls(k)}" aria-label="${NAMES[k] || k}">${label(k)}</button>`).join('');
  // Docked in the sheet (or page) rather than the form, so it can sit at the screen's bottom edge;
  // the form gets room underneath so nothing ends up hidden behind it.
  const dock = input.closest('dialog') || document.body;
  dock.append(pad);
  const room = input.closest('form');
  const keep = (e: Event) => e.preventDefault(); // keep focus in the field
  pad.addEventListener('pointerdown', keep);
  pad.addEventListener('mousedown', keep);
  pad.addEventListener('click', e => {
    const k = (e.target as Element).closest<HTMLElement>('button')?.dataset.k;
    if (!k) return;
    let v = input.value;
    if (k === 'C') v = '';
    else if (k === '⌫') v = v.slice(0, -1);
    else if (k === '>') { settle(); closePad(); input.blur(); return; } // work out the sum and put the keypad away
    else if (OPS.includes(k)) { if (!v) return; v = v.replace(TRAIL_OP, '') + k; }
    else if (k === '.') { if (!/\d*\.\d*$/.test(v)) v += /\d$/.test(v) ? '.' : '0.'; }
    else if (k === '000') { if (!/[1-9]\d*(\.\d*)?$/.test(v) || /\./.test(v.split(/[-+÷×−]/).pop()!)) return; v += '000'; } // only after a whole number that isn't 0
    else v += k;
    input.value = v;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const openPad = () => {
    if (!pad.hidden) return;
    pad.hidden = false;
    if (room) room.style.paddingBottom = pad.offsetHeight + 16 + 'px';
    input.scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('focus', openPad);
  input.addEventListener('click', openPad); // a tap on the field that already has focus
  function closePad() {
    pad.hidden = true;
    if (room) room.style.paddingBottom = '';
  }
  input.addEventListener('blur', closePad);
  // a tap anywhere else puts the keypad away, like a keyboard
  dock.addEventListener('pointerdown', e => { const t = e.target as Node; if (!pad.hidden && t !== input && !pad.contains(t)) closePad(); });
}
