// The editor sheet: a modal <dialog> holding one form.
import { $ } from '../lib/dom.ts';
import { errMsg, toast } from './toast.ts';

export const sheet = () => $<HTMLDialogElement>('#sheet');

export const closeBtn = `<button class="btn icon" value="cancel" formnovalidate aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>`;

/**
 * Show a form in the sheet. onSubmit gets the button's value ('save', 'delete'…); returning false keeps
 * the sheet open (e.g. a field needs fixing). A thrown error is shown as a toast.
 */
export function openSheet(html: string, onSubmit: (form: HTMLFormElement, action: string) => unknown, onReady?: (form: HTMLFormElement) => void) {
  const d = sheet();
  d.innerHTML = `<form method="dialog" novalidate>${html}</form>`;
  const form = $<HTMLFormElement>('form', d);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const action = (e.submitter as HTMLButtonElement | null)?.value || '';
    if (action === 'cancel') { d.close(); return; }
    try {
      if ((await onSubmit(form, action)) !== false) d.close();
    } catch (err) { toast(errMsg(err)); }
  });
  d.showModal();
  onReady?.(form);
}

/** A form's named fields, typed by the caller (form.elements.amount and so on). */
export const fields = <T>(form: HTMLFormElement) => form.elements as unknown as T;
