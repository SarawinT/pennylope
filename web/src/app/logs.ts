// Settings → Logs. This device keeps its own short log (it may not reach the PC); entries are also sent to the PC's log.
import * as db from '../data/db.ts';
import { pad, today } from '../lib/dates.ts';
import { $maybe } from '../lib/dom.ts';
import { errMsg } from '../components/toast.ts';
import { ui } from '../state/ui.ts';
import { route } from './router.ts';

const KEY = 'deviceLog';
const deviceLog: string[] = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } })();
const showing = () => ui.logs && route() === 'settings';

export function note(msg: string, send = true) {
  const d = new Date(), line = `${today()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${msg}`;
  deviceLog.push(line);
  while (deviceLog.length > 300) deviceLog.shift();
  try { localStorage.setItem(KEY, JSON.stringify(deviceLog)); } catch { /* storage full */ }
  if (send) db.api('/api/clientlog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ device: db.deviceId() || '', message: msg }) }).catch(() => {});
  if (showing()) renderLogs();
}

let lastSyncProblem = '';
/** Log sync failures once (not every retry), and when sync works again. */
export function noteSync() {
  const s = db.sync;
  if (s.status === 'offline' || s.status === 'unpaired') {
    const msg = `sync failed (${s.status}): ${s.error || 'no response'}${/fetch|network/i.test(s.error) ? ' (PC unreachable, or this phone does not trust its certificate yet)' : ''}`;
    if (msg !== lastSyncProblem) { lastSyncProblem = msg; note(msg, false); }
  } else if (s.status === 'ok' && lastSyncProblem) {
    lastSyncProblem = '';
    note('sync working again');
  }
}

export async function renderLogs() {
  if (!$maybe('#logs')) return;
  const fill = (sel: string, lines: string[]) => {
    const el = $maybe(sel);
    if (!el) return;
    const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 20;
    el.textContent = lines.length ? lines.join('\n') : '(empty)';
    if (atEnd) el.scrollTop = el.scrollHeight;
  };
  fill('#log-device', deviceLog);
  try {
    const r: { lines: string[] } = await (await db.api('/api/logs')).json();
    fill('#log-server', r.lines.slice(-500));
  } catch (e) { fill('#log-server', [`Couldn't load the PC's log: ${errMsg(e)}`]); }
}

/** Record errors on this device, and keep an open log view fresh. */
export function startLogs() {
  addEventListener('error', e => note(`error: ${e.message} (${String(e.filename || '').split('/').pop()}:${e.lineno})`));
  addEventListener('unhandledrejection', e => note(`error: ${errMsg(e.reason)}`));
  setInterval(() => { if (showing() && document.visibilityState === 'visible') renderLogs(); }, 3000);
}
