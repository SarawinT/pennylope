import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/lib/dates.ts';
import { bigExpense, compareMonth, noSpendStreak, type Exp } from '../src/lib/insights.ts';

let n = 0;
const e = (date: string, amount: number, cat = 'meal', group = 'food'): Exp => ({ id: 'x' + n++, date, amount, cat, group });
/** One expense a day from `from` to `to`. */
function daily(from: string, to: string, amount: number, cat = 'meal', group = 'food') {
  const out: Exp[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(e(d, amount, cat, group));
  return out;
}
const prev = [
  { from: '2026-09-01', to: '2026-09-30' },
  { from: '2026-10-01', to: '2026-10-31' },
  { from: '2026-11-01', to: '2026-11-30' },
];
const cur = { from: '2026-12-01', to: '2026-12-31' };

test('a group well above its usual pace is a spike; the month as a whole runs high', () => {
  const exps = [
    ...daily('2026-09-01', '2026-12-14', 10000), // food every day, steady
    ...prev.flatMap(p => [e(addDays(p.from, 2), 20000, 'bar', 'drinks'), e(addDays(p.from, 9), 20000, 'bar', 'drinks')]),
    e('2026-12-03', 60000, 'bar', 'drinks'), e('2026-12-08', 60000, 'bar', 'drinks'),
  ];
  const r = compareMonth(exps, cur, prev, '2026-12-14')!;
  assert.equal(r.spike?.group, 'drinks');
  assert.equal(r.spike?.usual, 40000);
  assert.equal(r.spike?.now, 120000);
  assert.ok(r.pace && r.pace.pct > 0.15);
});

test('steady spending: no spike, no pace note', () => {
  const r = compareMonth(daily('2026-09-01', '2026-12-14', 10000), cur, prev, '2026-12-14')!;
  assert.equal(r.spike, null);
  assert.equal(r.pace, null);
});

test('spending less than usual shows as a negative pace', () => {
  const exps = [...daily('2026-09-01', '2026-11-30', 10000), ...daily('2026-12-01', '2026-12-14', 6000)];
  const r = compareMonth(exps, cur, prev, '2026-12-14')!;
  assert.ok(r.pace && Math.abs(r.pace.pct + 0.4) < 0.001);
});

test('too early in the month, or too little history: nothing', () => {
  const exps = daily('2026-09-01', '2026-12-14', 10000);
  assert.equal(compareMonth(exps, cur, prev, '2026-12-04'), null);
  assert.equal(compareMonth(daily('2026-11-01', '2026-12-14', 10000), cur, prev, '2026-12-14'), null);
});

test('an expense far above the usual for its category', () => {
  const exps = [
    ...daily('2026-09-01', '2026-12-14', 10000),
    e('2026-10-01', 50000, 'shoes', 'shopping'), e('2026-11-01', 60000, 'shoes', 'shopping'), e('2026-11-20', 40000, 'shoes', 'shopping'),
    e('2026-12-12', 250000, 'shoes', 'shopping'),
  ];
  const b = bigExpense(exps, '2026-12-14', 300000)!;
  assert.equal(b.tx.amount, 250000);
  assert.equal(b.usual, 50000);
  assert.equal(b.times, 5);
  // small in money terms: not worth a card
  assert.equal(bigExpense([...exps.slice(0, -1), e('2026-12-12', 3000, 'gum', 'food'), e('2026-10-01', 500, 'gum', 'food'), e('2026-10-02', 500, 'gum', 'food'), e('2026-10-03', 500, 'gum', 'food')], '2026-12-14', 300000), null);
});

test('no-spend streak, only for someone who logs most days', () => {
  const exps = daily('2026-11-01', '2026-12-11', 10000);
  assert.equal(noSpendStreak(exps, '2026-12-14'), 3);
  assert.equal(noSpendStreak([...exps, e('2026-12-14', 100)], '2026-12-14'), 0);
  assert.equal(noSpendStreak(exps, '2026-12-12'), 0); // one quiet day isn't a streak
  const sparse = daily('2026-11-01', '2026-12-11', 10000).filter((_, i) => i % 4 === 0);
  assert.equal(noSpendStreak(sparse, '2026-12-14'), 0);
});
