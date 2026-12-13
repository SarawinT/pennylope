// The sync status pill in the sidebar (and next to page titles on phones).
import * as db from '../data/db.ts';
import { $, $$, $maybe, esc } from '../lib/dom.ts';

export function syncText() {
  const s = db.sync;
  if (s.status === 'syncing') return 'Syncing…';
  if (s.status === 'unpaired') return 'Not paired';
  if (s.status === 'offline') return s.pending ? `Offline · ${s.pending} to sync` : 'Offline';
  if (s.status === 'ok') return s.pending ? `${s.pending} to sync` : 'All filed';
  return '…';
}

export function renderSync() {
  const s = db.sync.status, cls = s === 'ok' ? 'ok' : s === 'syncing' ? 'busy' : s === 'idle' ? '' : 'err';
  const html = `<span class="dot ${cls}"></span><span>${esc(syncText())}</span>`;
  $('#sync-pill').innerHTML = html;
  $$('[data-sync]').forEach(e => { e.innerHTML = html; });
  const st = $maybe('#sync-status');
  if (st) st.textContent = syncText();
}

/** The phone-only copy of the pill, placed in a page head. */
export const phoneSync = () => `<span class="phone-sync" data-sync></span>`;
