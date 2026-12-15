// App-styled dropdowns. Every <select class="input"> is kept (hidden) as the
// source of truth, so forms and change handlers work unchanged; a button and a
// popup list replace it on screen. New selects are picked up automatically.
// A select with data-clearable gets an × while something other than its first
// option ("All …") is chosen: it puts the first option back.

const SEARCH_AT = 10; // show a filter box for lists longer than this

interface Item { el: HTMLDivElement; opt: HTMLOptionElement; text: string }
interface OpenList {
  sel: HTMLSelectElement;
  btn: HTMLButtonElement;
  pop: HTMLDivElement;
  items: Item[];
  active: number;
  search: HTMLInputElement | null;
}

let open: OpenList | null = null;

export function enhanceAll(root: ParentNode = document) {
  root.querySelectorAll<HTMLSelectElement>('select.input:not([data-dd])').forEach(enhance);
}

export function startAutoEnhance() {
  enhanceAll();
  new MutationObserver(muts => {
    for (const m of muts) for (const n of m.addedNodes) {
      if (!(n instanceof Element)) continue;
      if (n instanceof HTMLSelectElement && n.matches('select.input')) enhance(n);
      else if (n.querySelector('select.input')) enhanceAll(n);
    }
  }).observe(document.body, { childList: true, subtree: true });
  // follow the button (the on-screen keyboard resizes the page on phones)
  addEventListener('resize', () => open && place(open));
  document.addEventListener('scroll', e => { if (open && !open.pop.contains(e.target as Node)) place(open); }, true);
  document.addEventListener('pointerdown', e => {
    const t = e.target as Node;
    if (open && !open.pop.contains(t) && !open.btn.contains(t)) close(false);
  }, true);
}

function enhance(sel: HTMLSelectElement) {
  if (sel.dataset.dd) return;
  sel.dataset.dd = '1';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'input dd-btn ' + [...sel.classList].filter(c => c !== 'input').join(' ');
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  const label = sel.getAttribute('aria-label') || sel.closest('label')?.firstChild?.textContent?.trim();
  if (label) btn.setAttribute('aria-label', label);
  if (sel.style.cssText) btn.style.cssText = sel.style.cssText;
  btn.innerHTML = '<span class="dd-text"></span><svg class="dd-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const clearable = 'clearable' in sel.dataset, first = () => sel.options[0];
  // the × sits inside the button (a span, not a nested button); keyboard users clear with Delete or Backspace
  const clear = document.createElement('span');
  if (clearable) {
    clear.className = 'dd-clear';
    clear.setAttribute('aria-hidden', 'true');
    clear.title = `Show ${(first()?.textContent || 'all').trim().toLowerCase()}`;
    clear.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    btn.append(clear);
    clear.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
    clear.addEventListener('click', e => { e.stopPropagation(); reset(sel); });
  }
  sel.classList.add('dd-native');
  sel.tabIndex = -1;
  sel.after(btn);
  const text = btn.querySelector('.dd-text')!;
  const sync = () => {
    const o = sel.options[sel.selectedIndex];
    text.textContent = o ? (o.textContent || '').trim() : '';
    if (clearable) btn.classList.toggle('has-clear', sel.selectedIndex > 0 && !sel.disabled);
    btn.disabled = sel.disabled;
    btn.title = btn.disabled && o ? (o.textContent || '').trim() : '';
  };
  sync();
  sel.addEventListener('change', sync);
  new MutationObserver(sync).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  // value set from code (sel.value = …) fires no event: re-sync when the button is shown or used
  btn.addEventListener('focus', sync);
  btn.addEventListener('click', () => (open?.sel === sel ? close() : show(sel, btn)));
  btn.addEventListener('keydown', e => {
    if (open?.sel === sel) return onPopKey(e);
    if (clearable && (e.key === 'Delete' || e.key === 'Backspace') && sel.selectedIndex > 0) { e.preventDefault(); reset(sel); return; }
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key) || (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)) {
      e.preventDefault(); e.stopPropagation();
      show(sel, btn, e.key.length === 1 && e.key !== ' ' ? e.key : '');
    }
  });
}

function show(sel: HTMLSelectElement, btn: HTMLButtonElement, typed = '') {
  close(false);
  const pop = document.createElement('div');
  pop.className = 'dd-pop';
  pop.setAttribute('role', 'listbox');
  const items: Item[] = [];
  const addOpt = (o: HTMLOptionElement, inGroup: boolean) => {
    const it = document.createElement('div');
    it.className = 'dd-opt' + (inGroup ? ' in-group' : '') + (o.selected ? ' sel' : '') + (o.disabled ? ' dis' : '');
    it.setAttribute('role', 'option');
    it.setAttribute('aria-selected', String(o.selected));
    it.id = 'dd-' + Math.random().toString(36).slice(2);
    const raw = o.textContent || '';
    const text = raw.replace(/^\s+/, '');
    it.innerHTML = '<span class="dd-check" aria-hidden="true"></span><span class="dd-label"></span>';
    it.querySelector('.dd-label')!.textContent = text;
    if (/^[\s ]*↳/.test(raw)) it.classList.add('child');
    const entry: Item = { el: it, opt: o, text: text.toLowerCase() };
    it.addEventListener('pointerdown', e => e.preventDefault()); // keep focus on the button/search
    it.addEventListener('click', () => { if (!o.disabled) choose(o.value); });
    it.addEventListener('pointermove', () => setActive(items.indexOf(entry)));
    items.push(entry);
    return it;
  };
  const list = document.createElement('div');
  list.className = 'dd-list';
  for (const child of sel.children) {
    if (child instanceof HTMLOptGroupElement) {
      const g = document.createElement('div');
      g.className = 'dd-group';
      g.textContent = child.label;
      list.append(g);
      for (const o of child.children) list.append(addOpt(o as HTMLOptionElement, true));
    } else list.append(addOpt(child as HTMLOptionElement, false));
  }
  let search: HTMLInputElement | null = null;
  if (items.length > SEARCH_AT || typed) {
    const s = search = document.createElement('input');
    s.className = 'dd-search';
    s.placeholder = 'Type to filter…';
    s.setAttribute('aria-label', 'Filter options');
    s.value = typed;
    s.addEventListener('input', () => filter(s.value));
    s.addEventListener('keydown', onPopKey);
    if (items.length <= SEARCH_AT) s.classList.add('slim');
    pop.append(s);
  }
  pop.append(list);
  // inside a modal <dialog> the popup must live in the dialog to be on top
  (btn.closest('dialog') || document.body).append(pop);
  open = { sel, btn, pop, items, active: -1, search };
  btn.setAttribute('aria-expanded', 'true');
  btn.classList.add('open');
  place(open);
  if (typed) filter(typed); else setActive(Math.max(0, items.findIndex(i => i.opt.selected)), true);
  (search && matchMedia('(hover: hover)').matches ? search : btn).focus({ preventScroll: true });
}

function place({ btn, pop }: OpenList) {
  const r = btn.getBoundingClientRect(), vh = innerHeight, vw = innerWidth;
  pop.style.minWidth = Math.max(r.width, 180) + 'px';
  pop.style.maxWidth = Math.min(420, vw - 16) + 'px';
  const below = vh - r.bottom - 8, above = r.top - 8;
  const up = below < 240 && above > below;
  pop.style.maxHeight = Math.min(360, up ? above : below) + 'px';
  const w = pop.offsetWidth;
  pop.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + 'px';
  if (up) { pop.style.top = ''; pop.style.bottom = (vh - r.top + 4) + 'px'; } else { pop.style.bottom = ''; pop.style.top = (r.bottom + 4) + 'px'; }
}

function filter(q: string) {
  if (!open) return;
  q = q.trim().toLowerCase();
  let first = -1;
  open.items.forEach((it, i) => {
    const hit = !q || it.text.includes(q);
    it.el.hidden = !hit;
    if (hit && first < 0 && !it.opt.disabled) first = i;
  });
  open.pop.querySelectorAll<HTMLElement>('.dd-group').forEach(g => {
    let n = g.nextElementSibling as HTMLElement | null, any = false;
    while (n && !n.classList.contains('dd-group')) { if (!n.hidden) any = true; n = n.nextElementSibling as HTMLElement | null; }
    g.hidden = !any;
  });
  setActive(first, true);
}

function setActive(i: number, scroll = false) {
  if (!open) return;
  open.items[open.active]?.el.classList.remove('active');
  open.active = i;
  const it = open.items[i];
  if (!it) { open.btn.removeAttribute('aria-activedescendant'); return; }
  it.el.classList.add('active');
  open.btn.setAttribute('aria-activedescendant', it.el.id);
  if (scroll) it.el.scrollIntoView({ block: 'nearest' });
}

function move(d: number) {
  if (!open) return;
  const { items } = open;
  let i = open.active;
  for (let k = 0; k < items.length; k++) {
    i = (i + d + items.length) % items.length;
    if (!items[i].el.hidden && !items[i].opt.disabled) return setActive(i, true);
  }
}

function onPopKey(e: KeyboardEvent) {
  if (!open) return;
  const k = e.key;
  if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); move(k === 'ArrowDown' ? 1 : -1); }
  else if (k === 'Home' || k === 'End') { if (e.target === open.search) return; e.preventDefault(); setActive(k === 'Home' ? 0 : open.items.length - 1, true); move(0); }
  else if (k === 'Enter') { e.preventDefault(); const it = open.items[open.active]; if (it && !it.el.hidden) choose(it.opt.value); }
  else if (k === 'Escape') { e.preventDefault(); close(); }
  else if (k === 'Tab') { close(false); return; }
  else if (!open.search && k.length === 1 && !e.ctrlKey && !e.metaKey) {
    // typeahead without a filter box
    const starts = (it: Item) => it.text.replace(/^[^\p{L}\p{N}]+/u, '').startsWith(k.toLowerCase());
    const from = open.active;
    const i = open.items.findIndex((it, j) => j > from && starts(it));
    const j = i >= 0 ? i : open.items.findIndex(starts);
    if (j >= 0) setActive(j, true);
  } else return;
  e.stopPropagation();
}

/** Back to the first option ("All …"), as if it had been picked. */
function reset(sel: HTMLSelectElement) {
  close(false);
  sel.selectedIndex = 0;
  sel.dispatchEvent(new Event('input', { bubbles: true }));
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}

function choose(value: string) {
  if (!open) return;
  const { sel } = open;
  close();
  if (sel.value === value) return;
  sel.value = value;
  sel.dispatchEvent(new Event('input', { bubbles: true }));
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}

function close(refocus = true) {
  if (!open) return;
  const { btn, pop } = open;
  open = null;
  pop.remove();
  btn.setAttribute('aria-expanded', 'false');
  btn.removeAttribute('aria-activedescendant');
  btn.classList.remove('open');
  if (refocus && btn.isConnected) btn.focus({ preventScroll: true });
}
