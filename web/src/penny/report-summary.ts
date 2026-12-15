// Penny's take on a week, month or year statement: a few plain sentences from the numbers on the page.
import { history, periodName, type Statement } from '../data/report.ts';
import { budgetStatus, spentFor } from '../data/totals.ts';
import { data } from '../data/derived.ts';
import { monthLabel, shortDate } from '../lib/dates.ts';
import { esc } from '../lib/dom.ts';
import { money } from '../lib/money.ts';
import { change, movers, savingsRate } from '../lib/report.ts';
import { thisMonth } from '../state/month.ts';
import type { Mood } from './avatar.ts';
import { ava, penny } from './penny.ts';

/** "up 5%", "down 12%" or "about the same as". */
function moved(now: number, before: number) {
  const p = change(now, before);
  if (p === null) return null;
  if (Math.abs(p) < 0.03) return 'about the same as';
  return `${p > 0 ? 'up' : 'down'} ${Math.abs(Math.round(p * 100))}% on`;
}

export function reportBrief(s: Statement) {
  const { sums: a, cmp: b, cur, mode } = s, P = penny();
  const cash = (v: number) => money(v, cur, { noCents: true });
  const name = (k: string) => data().rep.get(k)?.name || k || 'Uncategorized';
  const what = periodName(mode, s.period);
  const lines: [string, string][] = [], has = s.cmpPeriods.length > 0 && (b.inc > 0 || b.exp > 0);
  const soFar = s.days ? ` so far (${s.days} day${s.days === 1 ? '' : 's'} in)` : '';
  let mood: Mood = 'noted';

  if (!a.n) return '';
  if (s.byCat) {
    const kind = a.inc > a.exp ? 'inc' : 'exp', v = a[kind];
    lines.push(['🏷️', `${kind === 'inc' ? 'Received' : 'Spent'} ${cash(v)}${soFar} across ${a.n} transaction${a.n === 1 ? '' : 's'}.`]);
    const m = has ? moved(v, b[kind]) : null;
    if (m) lines.push(['📊', `That's ${m} ${esc(s.cmpLabel)} (${cash(b[kind])}).`]);
  } else {
    const rate = savingsRate(a);
    if (a.net >= 0) lines.push(['💰', `You earned ${cash(a.inc)} and spent ${cash(a.exp)}${soFar}, keeping ${cash(a.net)}${rate !== null ? ` (${Math.round(rate * 100)}% of what came in)` : ''}.`]);
    else lines.push(['💸', `You spent ${cash(a.exp)} against ${cash(a.inc)} coming in${soFar}: ${cash(-a.net)} more than you earned.`]);
    mood = a.net < 0 ? 'shocked' : has && a.net > b.net ? 'happy' : 'noted';

    if (has) {
      const e = moved(a.exp, b.exp), i = moved(a.inc, b.inc);
      const parts = [e && `spending was ${e} ${esc(s.cmpLabel)}`, i && `income ${i.replace(' on', '')}`].filter(Boolean);
      if (parts.length) lines.push(['📊', `${parts.join('; ')}${s.days ? ` (all of it, against ${s.days} days so far)` : ''}.`.replace(/^./, c => c.toUpperCase())]);
    }

    // where this period stands against earlier ones
    const past = history(s, mode === 'year' ? 30 : mode === 'month' ? 12 : 8);
    if (!s.days && past.length >= 2) {
      if (a.net < 0) {
        const lastRed = [...past].reverse().find(x => x.net < 0);
        if (!lastRed) lines.push(['📉', `The first ${mode} in the red in your records${mode === 'year' ? ` (since ${past[0].period})` : ` of the last ${past.length + 1} ${mode}s`}.`]);
        else if (lastRed.period === past[past.length - 1].period) lines.push(['📉', `A second ${mode} in a row in the red.`]);
        else lines.push(['📉', `The first ${mode} in the red since ${mode === 'month' ? monthLabel(lastRed.period) : periodName(mode, lastRed.period).replace(/^Week/, 'the week')}.`]);
      } else if (past.every(x => x.net < a.net)) {
        lines.push(['🏆', mode === 'year' ? 'Your best year for saving yet.' : `Your best ${mode} for saving in the last ${past.length + 1}.`]);
        mood = 'happy';
      }
    }
  }

  if (has) {
    const kind = s.byCat && a.inc > a.exp ? 'inc' : 'exp';
    const m = movers(s.byCat ? a.byCat : a.byGroup, s.byCat ? b.byCat : b.byGroup, kind, 1);
    const parts = [
      m.up[0] && `the biggest jump was ${esc(name(m.up[0].key))}, ${money(m.up[0].delta, cur, { sign: true, noCents: true })}${m.up[0].pct === null ? ' (new)' : ` (+${Math.round(m.up[0].pct * 100)}%)`}`,
      m.down[0] && `${kind === 'exp' ? 'you cut' : 'less came from'} ${esc(name(m.down[0].key))} by ${cash(-m.down[0].delta)}`,
    ].filter(Boolean);
    if (parts.length) lines.push(['🔀', `${parts.join('; ')}.`.replace(/^./, c => c.toUpperCase())]);
  }

  // budgets: this month's, or how often each went over during the year
  if (!s.byCat && data().budgets.length) {
    if (mode === 'month') {
      const rows = budgetStatus(s.period), over = rows.filter(r => r.spent > r.b.amount);
      if (rows.length) lines.push(['🎯', over.length ? `${over.map(r => `${esc(r.c.name)} went over by ${money(r.spent - r.b.amount, r.cur, { noCents: true })}`).join('; ')}.` : `All ${rows.length} budget${rows.length === 1 ? '' : 's'} stayed within ${rows.length === 1 ? 'its limit' : 'their limits'}.`]);
    } else if (mode === 'year') {
      const months = Array.from({ length: 12 }, (_, i) => `${s.period}-${String(i + 1).padStart(2, '0')}`).filter(m => m <= thisMonth());
      const worst = budgetStatus(thisMonth()).map(r => ({ r, over: months.filter(m => spentFor(r.b, m) > r.b.amount).length })).sort((x, y) => y.over - x.over)[0];
      if (worst) lines.push(['🎯', worst.over ? `${esc(worst.r.c.name)} went over its budget in ${worst.over} of ${months.length} months.` : `Every budget stayed within its limit each month.`]);
    }
  }

  const ns = s.noSpend, gap = s.byCat ? null : ns.gaps[0];
  if (s.byCat) { /* days without this category say nothing about logging or saving */ }
  else if (gap) lines.push(['🕳', `Nothing was logged for ${gap.days} days (${shortDate(gap.from)} → ${shortDate(gap.to)}): some entries may be missing, so these numbers may be low.`]);
  else if (ns.days >= 3) lines.push(['🌱', `${ns.days} no-spend days${ns.longest.days > 1 ? `, the longest run ${ns.longest.days} days` : ''}.`]);

  return `<div class="card brief st-brief"><div class="brief-ava">${ava(mood, 64, 'var(--accent-soft)', P.name)}</div>
    <div class="brief-body"><div class="brief-head"><h2>${esc(what)} in review</h2><span class="muted small">${esc(P.name)}'s take${has ? ` · compared with ${esc(s.cmpLabel)}` : ''}</span></div>
    <ul class="st-points">${lines.slice(0, 6).map(([em, t]) => `<li><span class="brief-em" aria-hidden="true">${em}</span>${t}</li>`).join('')}</ul></div></div>`;
}
