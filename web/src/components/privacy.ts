// "Hide amounts": an eye button on Overview that shows its amounts as ฿••••• on this device, until it's tapped
// again. Only Overview is hidden: other pages, and sheets opened over Overview, show amounts as usual.
import { onClick } from '../app/actions.ts';
import { render, route } from '../app/router.ts';
import { setAmountsHidden } from '../lib/money.ts';
import { sheet } from './sheet.ts';

const KEY = 'hideAmounts';

/** True when hiding is switched on (it applies to Overview only). */
export const hideOn = () => localStorage.getItem(KEY) === '1';

/** Called once at start. */
export function startPrivacy() { setAmountsHidden(() => hideOn() && route() === '' && !sheet().open); }

const EYE = '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';
const EYE_OFF = '<path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.4 3.3M6.6 6.6C3.6 8.5 2 12 2 12s3.5 7 10 7c1.9 0 3.6-.6 5-1.5M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/>';

export const eyeBtn = () => {
  const on = hideOn(), label = on ? 'Show amounts on Overview' : 'Hide amounts on Overview';
  return `<button class="btn icon eye-btn ${on ? 'on' : ''}" data-action="hide-amounts" aria-pressed="${on}" title="${label}" aria-label="${label}"><svg viewBox="0 0 24 24">${on ? EYE_OFF : EYE}</svg></button>`;
};

export function toggleAmounts() {
  if (hideOn()) localStorage.removeItem(KEY); else localStorage.setItem(KEY, '1');
  render();
}
onClick('hide-amounts', toggleAmounts);
