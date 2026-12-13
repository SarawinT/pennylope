// Event delegation: elements say what they do with data-action="name", and the module that owns that
// action registers a handler for it here. One listener per event type serves the whole app.

type Handler<E extends HTMLElement, Ev extends Event> = (el: E, e: Ev) => unknown;

const clicks = new Map<string, Handler<HTMLElement, MouseEvent>>();
const changes = new Map<string, Handler<HTMLElement, Event>>();
const inputs = new Map<string, Handler<HTMLElement, Event>>();

function add<E extends HTMLElement, Ev extends Event>(map: Map<string, Handler<HTMLElement, Ev>>, name: string, fn: Handler<E, Ev>) {
  if (map.has(name)) throw new Error(`action ${name} registered twice`);
  map.set(name, fn as Handler<HTMLElement, Ev>);
}

/** A click on a [data-action] element (not a form field). */
export const onClick = <E extends HTMLElement = HTMLElement>(name: string, fn: Handler<E, MouseEvent>) => add(clicks, name, fn);
/** A change of a [data-action] field (selects, dates, files). */
export const onChange = <E extends HTMLElement = HTMLSelectElement>(name: string, fn: Handler<E, Event>) => add(changes, name, fn);
/** Every keystroke in a [data-action] field. */
export const onInput = <E extends HTMLElement = HTMLInputElement>(name: string, fn: Handler<E, Event>) => add(inputs, name, fn);

export function startActions() {
  document.addEventListener('click', e => {
    const el = (e.target as Element).closest<HTMLElement>('[data-action]');
    if (!el || el.tagName === 'SELECT' || el.tagName === 'INPUT') return;
    clicks.get(el.dataset.action!)?.(el, e);
  });
  for (const [type, map] of [['change', changes], ['input', inputs]] as const) {
    document.addEventListener(type, e => {
      const el = e.target as HTMLElement;
      const name = el.dataset?.action;
      if (name) map.get(name)?.(el, e);
    });
  }
}
