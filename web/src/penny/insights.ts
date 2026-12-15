// Insight cards for Penny's briefing: a group running well above usual, the month as a whole running high or
// low, an unusually big expense, and no-spend streaks. Worked out from this device's copy of your history.
import { onClick } from '../app/actions.ts';
import { curOf, data } from '../data/derived.ts';
import { addMonths, shortDate, today } from '../lib/dates.ts';
import { esc } from '../lib/dom.ts';
import { bigExpense, compareMonth, noSpendStreak, type Exp } from '../lib/insights.ts';
import { money } from '../lib/money.ts';
import { monthEnd, monthStart } from '../state/month.ts';
import { scope } from '../state/scope.ts';
import { showTxRange } from '../state/ui.ts';
import type { Mood } from './avatar.ts';

/** key names the card for dismissing it: the same finding keeps the same key all day. */
export interface InsightItem { key: string; em: string; text: string; cta: string; mood?: Mood }

/** Expenses in a currency (and the scoped account), as plain records; transfers and excluded rows left out. */
function expenses(cur: string): Exp[] {
  const { txs, ckey, gkey } = data(), sc = scope();
  const out: Exp[] = [];
  for (const t of txs) {
    if (t.amount >= 0 || t.exclude_report || t.transfer_id || curOf(t) !== cur || (sc && t.account_id !== sc)) continue;
    out.push({ id: t.id, date: t.date, amount: -t.amount, cat: ckey(t.category_id), group: gkey(t.category_id) });
  }
  return out;
}

/** Up to two insight cards for month `m` (the current one), and the no-spend streak in days. */
export function insights(m: string, cur: string): { items: InsightItem[]; streak: number } {
  const exps = expenses(cur), now = today(), { rep } = data();
  const name = (key: string) => rep.get(key)?.name || key;
  const cash = (v: number) => money(v, cur, { noCents: true });
  const from = monthStart(m), to = monthEnd(m);
  const prev = [1, 2, 3].map(i => { const p = addMonths(m, -i); return { from: monthStart(p), to: monthEnd(p) }; });
  const items: InsightItem[] = [];

  const cmp = compareMonth(exps, { from, to }, prev, now);
  if (cmp?.spike) {
    const s = cmp.spike;
    items.push({
      key: `spike:${s.group}`, em: '📈', mood: 'shocked',
      text: `${name(s.group)} is ${Math.round(s.pct * 100)}% above usual: ${cash(s.now)} so far, against about ${cash(s.usual)} by this point in recent months.`,
      cta: `<button class="link" data-action="brief-group" data-key="${esc(s.group)}" data-from="${from}" data-to="${now}">See them</button>`,
    });
  }

  const full = prev.map(p => exps.filter(e => e.date >= p.from && e.date <= p.to).reduce((s, e) => s + e.amount, 0)).filter(v => v > 0);
  const big = full.length ? bigExpense(exps, now, full.reduce((a, b) => a + b, 0) / full.length) : null;
  if (big) {
    const times = big.times >= 10 ? Math.round(big.times) : Math.round(big.times * 10) / 10;
    items.push({
      key: `big:${big.tx.id}`, em: '🔎',
      text: `${money(big.tx.amount, cur)} for ${name(big.tx.cat)} on ${shortDate(big.tx.date)} is about ${times}× what it usually costs (${cash(big.usual)}).`,
      cta: `<button class="link" data-action="edit-tx" data-id="${esc(big.tx.id)}">See it</button>`,
    });
  }

  if (cmp?.pace && items.length < 2) {
    const p = cmp.pace, pct = Math.round(Math.abs(p.pct) * 100);
    items.push(p.pct < 0
      ? { key: 'pace-low', em: '🌱', mood: 'happy', text: `You've spent ${pct}% less than usual so far this month: ${cash(p.now)}, against about ${cash(p.usual)} by now in recent months.`, cta: '<a href="#/reports">See reports</a>' }
      : { key: 'pace-high', em: '📊', text: `Spending is running ${pct}% above usual this month: ${cash(p.now)} so far, against about ${cash(p.usual)} by now in recent months.`, cta: '<a href="#/reports">See reports</a>' });
  }

  return { items: items.slice(0, 2), streak: noSpendStreak(exps, now) };
}

onClick('brief-group', el => showTxRange(el.dataset.from!, el.dataset.to!, { category: el.dataset.key!, type: 'expense' }));
