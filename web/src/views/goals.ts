// Goals, shown on the Budgets & Goals page: what you're saving for, how far along each goal is, and
// what to put aside this month.
import { onClick } from '../app/actions.ts';
import { render } from '../app/router.ts';
import { data } from '../data/derived.ts';
import { goalStatuses, setAside, type GoalStatus } from '../data/goals.ts';
import { parseDay, shortDate } from '../lib/dates.ts';
import { esc, safeColor } from '../lib/dom.ts';
import { money } from '../lib/money.ts';
import { penny, scene } from '../penny/penny.ts';
import { scope } from '../state/scope.ts';
import '../editors/goal.ts';

const open = new Set<string>(); // goals whose history is shown
let showArchived = false;

const byDate = (d: string) => parseDay(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const PENCIL = '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/></svg>';

/** One line on how the goal is doing. HTML. */
export function paceText(s: GoalStatus) {
  const { g, cur } = s, m = (v: number) => money(v, cur, { noCents: true });
  if (s.reached) return `🎉 Reached${s.progress > g.target ? `, with ${m(s.progress - g.target)} extra` : ''}.`;
  if (s.overdue) return `⏰ ${esc(byDate(g.deadline))} has passed; ${m(s.rem)} still to go.`;
  if (s.perMonth !== null) {
    return `📅 By ${esc(byDate(g.deadline))}: about <b>${m(s.perMonth)}</b> a month. ${s.leftNow ? `${m(s.leftNow)} still to add this month.` : '✓ This month is done.'}`;
  }
  return s.added > 0 ? `${m(s.added)} added this month.` : 'No date set: add one and I’ll work out a monthly amount.';
}

function goalCard(s: GoalStatus) {
  const { g, cur } = s, col = safeColor(g.color), acc = data().acc.get(g.account_id), entries = data().goalEntries.get(g.id) || [];
  const isOpen = open.has(g.id);
  const actions = g.archived ? '' : g.mode === 'saved'
    ? `<button class="btn primary" data-action="goal-add" data-id="${esc(g.id)}">🐷 Set aside</button>${s.progress > 0 ? `<button class="btn" data-action="goal-take" data-id="${esc(g.id)}">↩️ Take out</button>` : ''}`
    : `<button class="btn primary" data-action="goal-transfer" data-id="${esc(g.id)}">🔁 Transfer in</button>`;
  const history = g.mode === 'saved' && entries.length ? `<button class="link small goal-hist-toggle" data-action="goal-history" data-id="${esc(g.id)}" aria-expanded="${isOpen}">${isOpen ? '▾' : '▸'} History (${entries.length})</button>
    ${isOpen ? `<div class="rows goal-hist">${entries.map(e => `<div class="row" role="button" tabindex="0" data-action="goal-entry" data-goal="${esc(g.id)}" data-id="${esc(e.id)}"><span class="muted small">${esc(shortDate(e.date))}</span><span class="grow small">${esc(e.note)}</span><span class="num ${e.amount < 0 ? 'exp' : 'inc'}">${money(e.amount, cur, { sign: true })}</span></div>`).join('')}</div>` : ''}` : '';
  return `<div class="card goal ${s.reached ? 'reached' : ''}" style="--gc:${col}">
    <div class="goal-head"><span class="goal-ico">${esc(g.icon || '🎯')}</span>
      <div class="grow"><div class="name">${esc(g.name)}${g.archived ? '<span class="badge">archived</span>' : ''}</div>
      <div class="muted small">${esc(acc?.name || 'No account')} · ${g.mode === 'saved' ? 'set aside' : 'whole account'}</div></div>
      <button class="btn icon" data-action="edit-goal" data-id="${esc(g.id)}" aria-label="Edit ${esc(g.name)}">${PENCIL}</button></div>
    <div class="goal-nums"><b class="num">${money(s.progress, cur)}</b><span class="muted"> of ${money(g.target, cur)}</span><span class="spacer"></span><b class="pct">${Math.floor(Math.min(s.p, 9.99) * 100)}%</b></div>
    <div class="track" role="progressbar" aria-label="${esc(g.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.round(s.p * 100))}"><div class="fill" style="width:${Math.max(0, Math.min(100, s.p * 100)).toFixed(1)}%"></div></div>
    <div class="goal-pace small ${s.overdue ? 'exp' : ''}">${paceText(s)}</div>
    ${actions ? `<div class="goal-actions">${actions}</div>` : ''}
    ${history}
  </div>`;
}

/** Per account: what's set aside for goals against the balance. */
function asideStrip(sc: string) {
  const { accounts, balance, goals } = data();
  const rows = accounts.filter(a => (!sc || a.id === sc) && goals.some(g => g.account_id === a.id && g.mode === 'saved' && !g.archived)).map(a => {
    const set = setAside(a.id), free = (balance.get(a.id) || 0) - set;
    return `<span class="muted">🐷 ${esc(a.name)}: <b>${money(set, a.currency)}</b> set aside · ${free < 0
      ? `<b class="exp">${money(-free, a.currency)} more than the account holds</b>`
      : `<b>${money(free, a.currency)}</b> free`}</span>`;
  });
  return rows.length ? `<div class="summary-strip">${rows.join('')}</div>` : '';
}

/** Compact goal rows (Home). */
export function goalRows(limit = Infinity) {
  const rows = goalStatuses(scope()).sort((a, b) => +a.reached - +b.reached);
  if (!rows.length) return '';
  return rows.slice(0, limit).map(s => `<div class="budget row goal-row" style="display:block;cursor:pointer;--gc:${safeColor(s.g.color)}" data-action="go-goals" role="link" tabindex="0">
    <div style="display:flex;gap:8px;align-items:center"><span>${esc(s.g.icon)}</span><span class="name grow">${esc(s.g.name)}</span><span class="num small"><b>${money(s.progress, s.cur, { noCents: true })}</b> <span class="muted">/ ${money(s.g.target, s.cur, { noCents: true })}</span></span></div>
    <div class="track"><div class="fill" style="width:${Math.max(0, Math.min(100, s.p * 100)).toFixed(1)}%"></div></div>
    <span class="status-label muted">${s.reached ? '🎉 Reached' : `${Math.floor(s.p * 100)}%${s.leftNow ? ` · ${money(s.leftNow, s.cur, { noCents: true })} to add this month` : s.perMonth !== null ? ' · on track this month' : ''}`}</span></div>`).join('');
}

/** The goals section of the Budgets & Goals page. */
export function goalsSection() {
  const sc = scope(), live = goalStatuses(sc), archived = goalStatuses(sc, true).filter(s => s.g.archived);
  const empty = `<div class="card goal-empty"><div>${scene('goal', 72)}</div><div><h2 style="margin:0 0 6px">What are you saving for?</h2>
    <p class="muted" style="margin:0 0 12px">A trip, a new laptop, a rainy-day fund… Make it a goal and ${esc(penny().name)} works out how much to put aside each month.</p>
    <button class="btn primary" data-action="new-goal">+ New goal</button></div></div>`;
  return `<section id="goals" class="goals-section" aria-labelledby="goals-h">
    <div class="section-head"><h2 id="goals-h"><span class="h-em">🚩</span>Goals</h2><button class="btn" data-action="new-goal">+ Goal</button></div>
    ${asideStrip(sc)}
    ${live.length ? `<div class="grid cols-2">${live.map(goalCard).join('')}</div>` : empty}
    ${archived.length ? `<div style="margin-top:20px"><button class="link" data-action="goal-archived" aria-expanded="${showArchived}">${showArchived ? '▾' : '▸'} Archived (${archived.length})</button>
      ${showArchived ? `<div class="grid cols-2" style="margin-top:12px">${archived.map(goalCard).join('')}</div>` : ''}</div>` : ''}
  </section>`;
}

onClick('goal-history', el => { const id = el.dataset.id!; if (open.has(id)) open.delete(id); else open.add(id); render(); });
onClick('goal-archived', () => { showArchived = !showArchived; render(); });
onClick('go-goals', () => { location.hash = '#/goals'; });
