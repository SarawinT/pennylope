// A date field that always reads YYYY-MM-DD. The browser's own <input type="date"> shows its date in
// the system's format (MM/DD/YYYY on most English setups) and can't be told otherwise, so the field
// is plain text, with a 📅 button that opens the browser's calendar from a hidden date input and
// copies the pick back. Typed dates are tidied on change ("2026-1-5" → "2026-01-05"); a date that
// doesn't exist marks the field invalid, and the change goes no further.
import { tidyDate } from '../lib/dates.ts';
import { esc } from '../lib/dom.ts';

/** The field's HTML. attrs go on the text input, e.g. `name="date" required` or `data-action="…"`. */
export function dateField(value: string, attrs = '') {
  return `<span class="date-field"><input class="input" type="text" inputmode="numeric" autocomplete="off" maxlength="10" placeholder="YYYY-MM-DD" value="${esc(value)}" ${attrs}>`
    + `<button type="button" class="date-pick" tabindex="-1" aria-label="Pick a date" title="Pick a date">📅</button>`
    + `<input type="date" class="date-native" tabindex="-1" aria-hidden="true"></span>`;
}

const textOf = (el: Element) => el.closest('.date-field')?.querySelector<HTMLInputElement>('input[type=text]');

export function startDateFields() {
  document.addEventListener('click', e => {
    const btn = (e.target as Element).closest('.date-pick');
    if (!btn) return;
    const text = textOf(btn)!, native = btn.nextElementSibling as HTMLInputElement;
    native.value = tidyDate(text.value) || '';
    try { native.showPicker(); } catch { native.focus(); native.click(); }
  });
  // capture, so a typed date is tidied (or stopped) before any [data-action] handler sees it
  document.addEventListener('change', e => {
    const el = e.target as HTMLInputElement;
    if (el.classList?.contains('date-native')) {
      e.stopPropagation(); // only the visible field's change counts
      const text = textOf(el)!;
      text.value = el.value;
      text.setCustomValidity('');
      text.dispatchEvent(new Event('input', { bubbles: true }));
      text.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (!el.closest?.('.date-field') || el.type !== 'text') return;
    const v = tidyDate(el.value);
    if (v === null) {
      el.setCustomValidity('Use YYYY-MM-DD, e.g. 2026-12-15');
      el.reportValidity();
      e.stopPropagation();
      return;
    }
    el.value = v;
    el.setCustomValidity('');
  }, true);
  // a form sent straight from a date it hasn't had a change event for yet: tidy (or stop) it first
  document.addEventListener('submit', e => {
    for (const el of (e.target as HTMLFormElement).querySelectorAll<HTMLInputElement>('.date-field input[type=text]')) {
      const v = tidyDate(el.value);
      if (v === null) {
        el.setCustomValidity('Use YYYY-MM-DD, e.g. 2026-12-15');
        el.reportValidity();
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      el.value = v;
    }
  }, true);
  document.addEventListener('input', e => {
    const el = e.target as HTMLInputElement;
    if (el.closest?.('.date-field') && el.type === 'text') el.setCustomValidity('');
  });
}
