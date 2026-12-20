// Penny's briefing on Overview: budgets at risk, payday and saving pace, insights (spending above or below usual,
// unusual expenses), goals, and yesterday's spending or a no-spend streak.
import { onClick } from '../app/actions.ts';
import { render } from '../app/router.ts';
import * as db from '../data/db.ts';
import { curOf, data } from '../data/derived.ts';
import { budgetStatus, totals } from '../data/totals.ts';
import { goalStatuses } from '../data/goals.ts';
import { statusOf } from '../data/cards.ts';
import '../components/cards.ts';
import { addDays, daysBetween, today, weekdayDate } from '../lib/dates.ts';
import { esc } from '../lib/dom.ts';
import { money } from '../lib/money.ts';
import { monthEnd, monthFrac, monthStart, startDay, thisMonth } from '../state/month.ts';
import { currency, scope } from '../state/scope.ts';
import { showTxRange, ui } from '../state/ui.ts';
import { txEditor } from '../editors/transaction.ts';
import type { Mood } from './avatar.ts';
import { insights } from './insights.ts';
import { markRecapSeen, recapItems } from './recap.ts';
import { ava, penny } from './penny.ts';

interface Item {
  /** Names the card for dismissing it on its own; a different finding (over budget rather than close) gets a new key. */
  key: string;
  em: string;
  text: string;
  /** HTML: a link or button. */
  cta: string;
}

const DISMISSED = 'briefDismissed';
/** Cards dismissed one at a time today: { day, keys }. */
const DISMISSED_ITEMS = 'briefDismissedItems';

function dismissedItems(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(DISMISSED_ITEMS) || 'null');
    if (v?.day === today() && Array.isArray(v.keys)) return new Set(v.keys);
  } catch { /* unreadable: start afresh */ }
  return new Set();
}
const budgetsLink = '<a href="#/budgets">See budgets</a>';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The briefing card, or '' when there's nothing to brief (no data, another month, dismissed today). */
export function briefing() {
  const m = thisMonth();
  if (db.isEmpty() || ui.month !== m || localStorage.getItem(DISMISSED) === today()) return '';
  const P = penny(), cur = currency(), from = monthStart(m), to = monthEnd(m), frac = monthFrac(m);
  const left = daysBetween(today(), to) + 1, payday = startDay() > 1 ? 'payday' : 'the new month';
  const items: Item[] = [];
  let mood: Mood = 'hello';
  const gone = dismissedItems(); // Penny's mood only answers to the cards still on show

  // a month (or year) just ended: Penny's recap comes first
  for (const r of recapItems()) {
    items.push(r);
    if (r.mood !== 'noted' && mood === 'hello') mood = r.mood;
  }

  // budgets
  const rows = budgetStatus(m).filter(r => r.cur === cur);
  const risky = rows.filter(r => r.p > Math.max(0.8, frac)).slice(0, 2);
  for (const r of risky) {
    if (!gone.has(`budget:${r.c.id}:${r.p > 1 ? 'over' : 'near'}`)) mood = 'shocked';
    items.push(r.p > 1
      ? { key: `budget:${r.c.id}:over`, em: '⛔', text: `${r.c.name} is over budget by ${money(r.spent - r.b.amount, r.cur)}.`, cta: budgetsLink }
      : { key: `budget:${r.c.id}:near`, em: '⚠️', text: `${r.c.name} is at ${Math.round(r.p * 100)}% of budget, with ${plural(left, 'day')} to ${payday}.`, cta: budgetsLink });
  }
  if (!risky.length && rows.length) items.push({ key: 'budgets-ok', em: '✅', text: `All ${rows.length} budget${rows.length === 1 ? ' is' : 's are'} on track.`, cta: budgetsLink });

  // credit cards: a statement due within five days (or late) that isn't marked paid, or a limit nearly used up
  for (const k of data().cards.filter(k => !k.archived)) {
    const s = statusOf(k), kc = data().acc.get(k.account_id)?.currency || cur;
    const pay = `<button class="link" data-action="card-paid" data-id="${esc(k.id)}">Mark paid</button>`;
    if (s.unpaid && s.toDue <= 5) {
      const key = `card-due:${k.id}:${s.last.to}:${s.toDue < 0 ? 'late' : 'soon'}`;
      if (!gone.has(key)) mood = 'shocked';
      items.push({ key, em: '💳', cta: pay,
        text: s.toDue < 0 ? `Your ${k.name} bill of ${money(s.last.total, kc)} was due ${weekdayDate(s.last.due)}. Paid it already? Mark it paid.`
          : `Your ${k.name} bill of ${money(s.last.total, kc)} is due ${s.toDue === 0 ? 'today' : s.toDue === 1 ? 'tomorrow' : `on ${weekdayDate(s.last.due)}`}.` });
    }
    if (s.used !== null && s.used >= 0.8) {
      const key = `card-limit:${k.id}:${s.current.to}:${s.used >= 1 ? 'over' : 'near'}`;
      if (!gone.has(key)) mood = 'shocked';
      items.push({ key, em: '💳', cta: '<a href="#/manage">See cards</a>',
        text: s.used >= 1 ? `${k.name} is over its limit: ${money(s.owed, kc)} owed on ${money(k.credit_limit, kc, { noCents: true })}.`
          : `${k.name} has ${Math.round(s.used * 100)}% of its limit in use (${money(s.owed, kc)} of ${money(k.credit_limit, kc, { noCents: true })}).` });
    }
  }

  // payday and pace
  const T = totals(from, to, cur);
  const when = weekdayDate(addDays(to, 1));
  let pace = '';
  if (T.inc > 0 && frac >= 0.15) {
    const save = T.inc - Math.round(T.exp / frac);
    pace = save >= 0 ? ` At this pace you'll save about ${money(save, cur, { noCents: true })}.` : ` At this pace you'll overspend by about ${money(-save, cur, { noCents: true })}.`;
    if (save > 0 && !risky.length && frac > 0.5 && !gone.has('payday')) mood = 'happy';
  }
  items.push({ key: 'payday', em: '📅', text: `${startDay() > 1 ? 'Payday' : 'A new month starts'} ${left === 1 ? 'tomorrow' : `on ${when}`}.${pace}`, cta: '<a href="#/reports">See reports</a>' });

  // insights: what stands out compared with recent months
  const ins = insights(m, cur);
  for (const i of ins.items) {
    items.push(i);
    if (gone.has(i.key)) continue;
    if (i.mood === 'shocked' && mood !== 'happy') mood = 'shocked';
    if (i.mood === 'happy' && mood === 'hello') mood = 'happy';
  }

  // goals: the one furthest behind this month, or a goal reached this month
  const goalsLink = '<a href="#/goals">See goals</a>';
  const gs = goalStatuses(scope()).filter(s => !s.reached || s.added > 0);
  const behind = gs.filter(s => s.leftNow).sort((a, b) => b.leftNow! / (b.perMonth || 1) - a.leftNow! / (a.perMonth || 1))[0];
  const reached = gs.find(s => s.reached && s.added > 0);
  if (reached) {
    if (!gone.has(`goal-reached:${reached.g.id}`)) mood = 'happy';
    items.push({ key: `goal-reached:${reached.g.id}`, em: '🎉', text: `You reached ${reached.g.name}: ${money(reached.progress, reached.cur, { noCents: true })} saved!`, cta: goalsLink });
  } else if (behind) {
    items.push({ key: `goal-behind:${behind.g.id}`, em: behind.g.icon || '🎯', text: `${behind.g.name}: put aside ${money(behind.leftNow!, behind.cur, { noCents: true })} more this month to stay on track (${Math.floor(behind.p * 100)}% there).`,
      cta: behind.g.mode === 'saved' ? `<button class="link" data-action="goal-add" data-id="${esc(behind.g.id)}">Set aside</button>` : `<button class="link" data-action="goal-transfer" data-id="${esc(behind.g.id)}">Transfer in</button>` });
  } else if (gs.some(s => s.perMonth !== null)) {
    items.push({ key: 'goals-ok', em: '🚩', text: `Your goals are on track this month.`, cta: goalsLink });
  }

  // yesterday
  const y = addDays(today(), -1), sc = scope();
  const ys = data().txs.filter(t => t.date === y && t.amount < 0 && !t.exclude_report && curOf(t) === cur && (!sc || t.account_id === sc));
  const ysum = ys.reduce((s, t) => s - t.amount, 0);
  items.push(ys.length
    ? { key: 'yesterday', em: '🧾', text: `You logged ${plural(ys.length, 'expense')} yesterday, ${money(ysum, cur)} in total. All filed.`, cta: `<button class="link" data-action="brief-yesterday" data-day="${y}">Review them</button>` }
    : ins.streak >= 2
      ? { key: 'streak', em: '🙌', text: `No spending for ${ins.streak} days in a row. Nice!`, cta: '<button class="link" data-action="brief-add">Forgot one? Add it</button>' }
      : { key: 'yesterday', em: '🧾', text: 'Nothing logged yesterday. Anything to add?', cta: '<button class="link" data-action="brief-add">Add one</button>' });

  const show = items.filter(i => !gone.has(i.key));
  if (!show.length) return '';
  const h = new Date().getHours(), hello = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const date = weekdayDate(today());
  return `<section class="card brief" aria-label="${esc(P.name)}'s briefing">
    <div class="brief-ava">${ava(mood, 64, 'var(--accent-soft)', P.name)}</div>
    <div class="brief-body">
      <div class="brief-head"><h2>${esc(hello)}, ${esc(P.callMe)}.</h2><span class="muted small">${esc(P.name)}'s briefing · ${esc(date)}</span><button class="link small brief-dismiss" data-action="brief-dismiss">Dismiss for today</button></div>
      <div class="brief-items">${show.map(i => `<div class="brief-item"><button class="brief-x" data-action="brief-item-dismiss" data-key="${esc(i.key)}" aria-label="Dismiss for today" title="Dismiss for today"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button><div><span class="brief-em" aria-hidden="true">${i.em}</span>${esc(i.text)}</div><div class="small">${i.cta}</div></div>`).join('')}</div>
    </div></section>`;
}

onClick('brief-dismiss', () => { localStorage.setItem(DISMISSED, today()); render(); });
onClick('brief-item-dismiss', el => {
  if (el.dataset.key!.startsWith('recap:')) markRecapSeen(el.dataset.key!); // a recap doesn't come back tomorrow
  const keys = dismissedItems().add(el.dataset.key!);
  localStorage.setItem(DISMISSED_ITEMS, JSON.stringify({ day: today(), keys: [...keys] }));
  const card = el.closest('.brief-item')!, brief = card.closest('.brief')!;
  // the last card takes the whole briefing with it; otherwise just this one goes, and the rest close up
  if (brief.querySelectorAll('.brief-item').length === 1) { brief.remove(); return; }
  card.remove();
});
onClick('brief-add', () => txEditor());
onClick('brief-yesterday', el => showTxRange(el.dataset.day!, el.dataset.day!, { type: 'expense' }));
