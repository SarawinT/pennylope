// The Settings card for push notifications: the PC sends a budget alert at 80%, a reminder to log
// when the day has nothing yet, and a recap when a month or year ends (internal/server/notify.go).
// Each device turns them on for itself.
import { onChange, onClick } from '../app/actions.ts';
import * as db from '../data/db.ts';
import { $$, $maybe, esc, isLocal } from '../lib/dom.ts';
import { errMsg, toast } from './toast.ts';

/** recap: missing (set before recaps existed) means on. */
interface Prefs { budget: boolean; reminder: boolean; reminder_at: string; recap?: boolean | null }

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

// The page re-renders on every data change: keep the card's last state so it doesn't flash or ask the PC each time.
let last = '', checkedAt = 0;

export const notificationsCard = () =>
  `<div class="card" id="notify-card">${last || '<h2><span class="h-em">🔔</span>Notifications</h2><div class="muted">Loading…</div>'}</div>`;

function fromB64url(s: string) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}
const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) =>
  !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

async function serverKey() {
  const { key }: { key: string } = await (await db.api('/api/push')).json();
  return fromB64url(key);
}

async function register(sub: PushSubscription, prefs?: Prefs): Promise<Prefs> {
  const res = await db.api('/api/push', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON(), device: db.deviceId(), prefs }),
  });
  return (await res.json()).prefs;
}

async function current() {
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) || null;
}

function set(html: string) {
  last = `<h2><span class="h-em">🔔</span>Notifications</h2>${html}`;
  const card = $maybe('#notify-card');
  if (card) card.innerHTML = last;
}

/** Fills the card with this device's state (asking the PC at most every few minutes unless forced). */
export async function showNotifications(force = false) {
  if (!force && last && Date.now() - checkedAt < 5 * 60_000) return;
  checkedAt = Date.now();
  if (!supported()) {
    set(isIOS() && !standalone()
      ? `<p>On iPhone, notifications only work in the Home Screen app. Install it with <i>Share → Add to Home Screen</i>, then turn them on there.</p>`
      : `<p>This browser can't receive notifications.</p>`);
    return;
  }
  if (!isLocal() && !db.token()) { set(`<p>Pair this device with your PC first.</p>`); return; }
  if (Notification.permission === 'denied') {
    set(`<p>Notifications are blocked for Pennylope. Allow them in the browser's site settings (or the phone's app settings), then come back here.</p>`);
    return;
  }
  try {
    let sub = await current();
    if (sub && Notification.permission === 'granted') {
      const key = await serverKey();
      if (!sameKey(sub.options.applicationServerKey, key)) { // paired with a different PC since
        await sub.unsubscribe();
        sub = await subscribe(key);
      }
      return renderOn(await register(sub));
    }
  } catch (err) {
    set(`<p class="muted">Can't reach the PC right now (${esc(errMsg(err))}). Notification settings need a connection to it.</p>`);
    return;
  }
  set(`<p>Penny can tap you on the shoulder when a budget reaches 80%, at night if you haven't logged anything that day, and with a recap when a month or year ends.</p>
    <p class="muted small">Your PC sends them, so it needs to be on and online. The phone doesn't need to be home.</p>
    <div class="actions"><button class="btn primary" data-action="notify-on">Turn on notifications</button></div>`);
}

function renderOn(p: Prefs) {
  set(`<div class="rows">
      <label class="check"><input type="checkbox" data-action="notify-pref" name="budget" ${p.budget ? 'checked' : ''}> Alert me when a budget reaches 80%</label>
      <label class="check"><input type="checkbox" data-action="notify-pref" name="reminder" ${p.reminder ? 'checked' : ''}> Remind me to log if nothing is added that day, at
        <input class="input" type="time" data-action="notify-pref" name="reminder_at" value="${esc(p.reminder_at)}" style="max-width:120px"></label>
      <label class="check"><input type="checkbox" data-action="notify-pref" name="recap" ${p.recap !== false ? 'checked' : ''}> Recap the month when it ends (and the year, after its last month)</label>
    </div>
    <p class="muted small">Sent by your PC, so it needs to be on at that time.</p>
    <div class="actions"><button class="btn danger left" data-action="notify-off">Turn off</button></div>`);
}

async function subscribe(key: Uint8Array) {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource });
}

onClick('notify-on', async el => {
  el.setAttribute('disabled', '');
  try {
    // Ask first, straight from the tap: iPhones only show the prompt for a user gesture.
    if (await Notification.requestPermission() !== 'granted') { await showNotifications(true); return; }
    const sub = (await current()) || await subscribe(await serverKey());
    renderOn(await register(sub));
    toast('Notifications on 🔔');
  } catch (err) {
    toast('Could not turn on notifications: ' + errMsg(err));
    el.removeAttribute('disabled');
  }
});

onClick('notify-off', async () => {
  try {
    const sub = await current();
    if (sub) {
      await db.api('/api/push/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
      await sub.unsubscribe();
    }
    toast('Notifications off');
  } catch (err) { toast(errMsg(err)); }
  showNotifications(true);
});

onChange<HTMLInputElement>('notify-pref', async () => {
  const f = (n: string) => $$<HTMLInputElement>(`#notify-card [name="${n}"]`)[0];
  const prefs: Prefs = { budget: f('budget').checked, reminder: f('reminder').checked, reminder_at: f('reminder_at').value || '23:00', recap: f('recap').checked };
  try {
    const sub = await current();
    if (!sub) return showNotifications(true);
    last = ''; // the checkboxes changed: rebuild from the answer
    renderOn(await register(sub, prefs));
    toast('Saved');
  } catch (err) { toast("Couldn't save (is the PC reachable?): " + errMsg(err)); }
});
