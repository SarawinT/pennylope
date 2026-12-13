// Small DOM helpers.

/** The element matching a selector; throws if the page doesn't have it (a bug, not a state to handle). */
export function $<E extends Element = HTMLElement>(sel: string, root: ParentNode = document): E {
  const el = root.querySelector<E>(sel);
  if (!el) throw new Error(`missing element ${sel}`);
  return el;
}
/** The element matching a selector, or null. */
export const $maybe = <E extends Element = HTMLElement>(sel: string, root: ParentNode = document): E | null => root.querySelector<E>(sel);
export const $$ = <E extends Element = HTMLElement>(sel: string, root: ParentNode = document): E[] => [...root.querySelectorAll<E>(sel)];

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escape text for use inside HTML (content or a quoted attribute). */
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ENTITIES[c]);

/** A category colour that is safe to put in a style attribute. */
export const safeColor = (c: string | undefined) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c! : '#7f8c8d');

/** True when this page is opened on the PC itself (not a phone on the LAN). */
export const isLocal = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

/** True while the user is typing in a field (so a background re-render would get in the way). */
export const isTyping = (el: Element | null = document.activeElement) => !!el && /INPUT|SELECT|TEXTAREA/.test(el.tagName);
