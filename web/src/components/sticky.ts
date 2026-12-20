// A toolbar that stays at the top of the screen while the page scrolls under it (Reports' period and filters).
// Marked .stuck once it has left its place, so it can show a shadow and, on a phone, shrink to the essentials.
import { ui } from '../state/ui.ts';

/** The markup to put just before the bar: an empty line that tells when the bar has left its place. */
export const stickyMark = '<div class="sticky-mark" aria-hidden="true"></div>';

export function mountSticky(root: HTMLElement) {
  const mark = root.querySelector<HTMLElement>('.sticky-mark'), bar = mark?.nextElementSibling;
  if (!mark || !bar || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(([e]) => bar.classList.toggle('stuck', !e.isIntersecting && e.boundingClientRect.top < 0));
  io.observe(mark);
  ui.cleanup.push(() => io.disconnect());
}
