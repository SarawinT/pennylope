// The "Customize Overview" sheet: tick the sections to show, move them up and down (or drag them on a
// desktop), and make a half-width card wide. Saved when you press Save.
import { $, $$, esc } from '../lib/dom.ts';
import { homeLayout, resetHomeLayout, saveHomeLayout, type Section } from '../state/home.ts';
import { closeBtn, openSheet } from './sheet.ts';
import { toast } from './toast.ts';

const UP = '<svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg>', DOWN = '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
const GRIP = '<svg viewBox="0 0 24 24" class="hc-grip" aria-hidden="true"><circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/></svg>';

const row = (s: Section) => `<li class="hc-row ${s.on ? '' : 'off'}" data-id="${esc(s.id)}" data-wide="${s.wide ? 1 : 0}" draggable="true">
  ${GRIP}
  <label class="hc-main"><input type="checkbox" ${s.on ? 'checked' : ''} aria-label="Show ${esc(s.name)}"><span class="hc-em">${s.em}</span><span class="hc-txt"><b>${esc(s.name)}</b><span class="muted small">${esc(s.about)}</span></span></label>
  ${s.canWide ? `<button type="button" class="btn hc-wide ${s.wide ? 'on' : ''}" data-hc="wide" aria-pressed="${s.wide}" title="Half or full width on a wide screen">${s.wide ? 'Wide' : 'Half'}</button>` : '<span class="hc-wide-gap"></span>'}
  <span class="hc-move"><button type="button" class="btn icon" data-hc="up" aria-label="Move ${esc(s.name)} up">${UP}</button><button type="button" class="btn icon" data-hc="down" aria-label="Move ${esc(s.name)} down">${DOWN}</button></span>
</li>`;

export function homeCustomizer() {
  openSheet(`<div class="sheet-head"><h3>Customize Overview</h3>${closeBtn}</div>
    <p class="muted small" style="margin:0">Tick what to show and put it in the order you like. Overview looks the same on every device.</p>
    <ol class="hc-list">${homeLayout().map(row).join('')}</ol>
    <div class="actions"><button class="btn left" value="reset" formnovalidate>Reset</button><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn primary" value="save">Save</button></div>`,
    async (form, action) => {
      if (action === 'reset') { await resetHomeLayout(); toast('Overview is back to the default'); return; }
      const rows = $$<HTMLElement>('.hc-row', form);
      if (!rows.some(r => $<HTMLInputElement>('input', r).checked)) { toast('Keep at least one section'); return false; }
      await saveHomeLayout(rows.map(r => ({ id: r.dataset.id!, on: $<HTMLInputElement>('input', r).checked, wide: r.dataset.wide === '1' })));
    },
    form => {
      const list = $('.hc-list', form);
      list.addEventListener('change', e => { const r = (e.target as Element).closest<HTMLElement>('.hc-row'); r?.classList.toggle('off', !$<HTMLInputElement>('input', r).checked); });
      list.addEventListener('click', e => {
        const b = (e.target as Element).closest<HTMLButtonElement>('[data-hc]'), r = b?.closest<HTMLElement>('.hc-row');
        if (!b || !r) return;
        if (b.dataset.hc === 'wide') {
          const on = r.dataset.wide !== '1';
          r.dataset.wide = on ? '1' : '0'; b.classList.toggle('on', on); b.textContent = on ? 'Wide' : 'Half'; b.setAttribute('aria-pressed', String(on));
          return;
        }
        const to = b.dataset.hc === 'up' ? r.previousElementSibling : r.nextElementSibling?.nextElementSibling ?? null;
        if (b.dataset.hc === 'up' && !to) return;
        if (b.dataset.hc === 'down' && !r.nextElementSibling) return;
        list.insertBefore(r, to);
        b.focus();
      });
      // desktop: drag a row to its place
      let dragged: HTMLElement | null = null;
      list.addEventListener('dragstart', e => { dragged = (e.target as Element).closest<HTMLElement>('.hc-row'); dragged?.classList.add('dragging'); e.dataTransfer?.setData('text/plain', ''); });
      list.addEventListener('dragend', () => { dragged?.classList.remove('dragging'); dragged = null; });
      list.addEventListener('dragover', e => {
        if (!dragged) return;
        e.preventDefault();
        const over = (e.target as Element).closest<HTMLElement>('.hc-row');
        if (!over || over === dragged) return;
        const box = over.getBoundingClientRect();
        list.insertBefore(dragged, e.clientY > box.top + box.height / 2 ? over.nextElementSibling : over);
      });
    });
}
