import { test } from 'node:test';
import assert from 'node:assert/strict';
import { average, buckets, clip, comparePeriods, csv, dailySpend, largest, movers, noSpend, periodFor, savingsRate, spanOf, stepPeriod, sumSpan, topNote, walk, weekOf, type Rec } from '../src/lib/report.ts';

let n = 0;
const r = (date: string, amount: number, group = 'food', cat = group, flow = true, note = ''): Rec => ({ id: 'r' + n++, date, amount, cat, group, note, flow });

test('a year is twelve budgeting months: with start day 25, 2026 runs 2025-12-25 → 2026-12-24', () => {
  assert.deepEqual(spanOf('year', '2026', 25), { from: '2025-12-25', to: '2026-12-24' });
  assert.deepEqual(spanOf('year', '2026', 1), { from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual(spanOf('month', '2026-12', 25), { from: '2026-11-25', to: '2026-12-24' });
  assert.equal(periodFor('year', '2025-12-26', 25), '2026');
  assert.equal(periodFor('year', '2025-12-24', 25), '2025');
  assert.equal(periodFor('month', '2026-12-15', 25), '2026-12');
});

test('compared periods: the one before, a year earlier, or an average of the earlier ones with data', () => {
  assert.deepEqual(comparePeriods('month', '2026-01', 'prev', '2020-01-01', 25), ['2025-12']);
  assert.deepEqual(comparePeriods('month', '2026-03', 'yoy', '2020-01-01', 25), ['2025-03']);
  assert.equal(comparePeriods('month', '2026-03', 'avg', '2020-01-01', 25).length, 12);
  assert.deepEqual(comparePeriods('month', '2026-03', 'avg', '2025-12-30', 25), ['2026-02', '2026-01']);
  assert.deepEqual(comparePeriods('year', '2026', 'avg', '2023-05-01', 25), ['2025', '2024', '2023']);
  assert.deepEqual(comparePeriods('year', '2026', 'prev', '2023-05-01', 25), ['2025']);
});

test('a running period is compared like for like, up to the same day', () => {
  const span = spanOf('month', '2026-12', 25), prev = spanOf('month', '2026-11', 25);
  const c = clip(span, [prev], '2026-12-15');
  assert.deepEqual(c.span, { from: '2026-11-25', to: '2026-12-15' });
  assert.deepEqual(c.cmp, [{ from: '2026-10-25', to: '2026-11-14' }]);
  assert.equal(c.days, 21);
  assert.equal(clip(prev, [], '2026-12-15').days, null);
});

test('sums by group and category, and averages', () => {
  const recs = [r('2026-01-02', -1000, 'food', 'meal'), r('2026-01-03', -500, 'food', 'snack'), r('2026-01-04', 9000, 'salary'), r('2026-01-05', -800, 'x', 'x', false)];
  const s = sumSpan(recs, { from: '2026-01-01', to: '2026-01-31' });
  assert.equal(s.exp, 1500); assert.equal(s.inc, 9000); assert.equal(s.net, 7500); assert.equal(s.n, 3);
  assert.equal(s.byGroup.get('food')!.exp, 1500);
  assert.equal(s.byCat.get('snack')!.exp, 500);
  const z = sumSpan(recs, { from: '2026-02-01', to: '2026-02-28' });
  const a = average([s, z]);
  assert.equal(a.exp, 750); assert.equal(a.byGroup.get('food')!.exp, 750);
  assert.equal(savingsRate(s), 7500 / 9000);
  assert.equal(savingsRate(z), null);
});

test('movers: biggest rises and falls, ignoring tiny changes', () => {
  const now = new Map([['travel', { inc: 0, exp: 50000, n: 3, ni: 0, ne: 3 }], ['food', { inc: 0, exp: 20000, n: 30, ni: 0, ne: 30 }], ['fun', { inc: 0, exp: 10100, n: 2, ni: 0, ne: 2 }]]);
  const before = new Map([['travel', { inc: 0, exp: 10000, n: 1, ni: 0, ne: 1 }], ['food', { inc: 0, exp: 30000, n: 30, ni: 0, ne: 30 }], ['fun', { inc: 0, exp: 10000, n: 2, ni: 0, ne: 2 }], ['gym', { inc: 0, exp: 5000, n: 1, ni: 0, ne: 1 }]]);
  const m = movers(now, before, 'exp');
  assert.deepEqual(m.up.map(x => x.key), ['travel']);
  assert.equal(m.up[0].pct, 4);
  assert.deepEqual(m.down.map(x => x.key), ['food', 'gym']);
  assert.equal(m.down[1].pct, -1);
});

test('the balance walk adds up: start + income − expense + other = end', () => {
  const recs = [r('2025-12-01', 100000), r('2026-01-02', -3000), r('2026-01-05', 20000), r('2026-01-06', -7000, 'xfer', 'xfer', false), r('2026-02-01', -1)];
  const w = walk(recs, { from: '2026-01-01', to: '2026-01-31' });
  assert.deepEqual(w, { start: 100000, inc: 20000, exp: 3000, other: -7000, end: 110000 });
  assert.equal(w.start + w.inc - w.exp + w.other, w.end);
});

test('no-spend days, the longest run, and they stop at today', () => {
  const recs = [r('2026-01-01', -100), r('2026-01-05', -100), r('2026-01-06', 5000)];
  const span = { from: '2026-01-01', to: '2026-01-31' };
  const d = dailySpend(recs, span);
  assert.equal(d.size, 2);
  const ns = noSpend(d, span, '2026-01-10');
  assert.equal(ns.days, 8); // 2,3,4,6,7,8,9,10
  assert.deepEqual(ns.longest, { days: 5, from: '2026-01-06', to: '2026-01-10' });
  assert.deepEqual(ns.gaps, []);
});

test('a long stretch with nothing logged is a gap, not a no-spend streak', () => {
  const span = { from: '2026-01-01', to: '2026-02-28' };
  const d = dailySpend([r('2026-01-01', -100), r('2026-01-03', -100), r('2026-01-25', -100)], span);
  const ns = noSpend(d, span, '2026-01-27');
  assert.deepEqual(ns.gaps, [{ days: 21, from: '2026-01-04', to: '2026-01-24' }]);
  assert.equal(ns.days, 3); // 2, 26, 27
  assert.deepEqual(ns.longest, { days: 2, from: '2026-01-26', to: '2026-01-27' });
});

test('per-kind counts', () => {
  const s = sumSpan([r('2026-01-02', -100, 'lend'), r('2026-01-03', 100, 'lend')], { from: '2026-01-01', to: '2026-01-31' });
  assert.deepEqual(s.byGroup.get('lend'), { inc: 100, exp: 100, n: 2, ni: 1, ne: 1 });
});

test('the most frequent note and the largest expenses', () => {
  const span = { from: '2026-01-01', to: '2026-01-31' };
  const recs = [r('2026-01-01', -100, 'f', 'f', true, 'Coffee'), r('2026-01-02', -120, 'f', 'f', true, ' coffee '), r('2026-01-03', -90, 'f', 'f', true, 'COFFEE'), r('2026-01-04', -9000, 'f', 'f', true, 'Rent'), r('2026-01-05', 50000)];
  assert.deepEqual(topNote(recs, span), { note: 'Coffee', n: 3, sum: 310 });
  assert.deepEqual(largest(recs, span, 'exp', 2).map(x => x.amount), [-9000, -120]);
  assert.equal(largest(recs, span, 'inc').length, 1);
});

test('chart buckets and CSV quoting', () => {
  assert.equal(buckets('year', '2026', 25).length, 12);
  assert.deepEqual(buckets('year', '2026', 25)[0], { from: '2025-12-25', to: '2026-01-24' });
  assert.equal(buckets('month', '2026-12', 25).length, 30);
  assert.equal(csv([['a,b', 'say "hi"', 3]]), '"a,b","say ""hi""",3\n');
});

test('a week is named by its first day: Sunday by default, or Monday', () => {
  assert.equal(weekOf('2026-12-16'), '2026-12-13'); // a Wednesday
  assert.equal(weekOf('2026-12-13'), '2026-12-13'); // the Sunday itself
  assert.equal(weekOf('2026-12-19'), '2026-12-13'); // Saturday ends it
  assert.equal(weekOf('2027-01-01'), '2026-12-27'); // across a year end
  assert.equal(weekOf('2026-12-16', 1), '2026-12-14'); // weeks from Monday
  assert.equal(weekOf('2026-12-14', 1), '2026-12-14');
  assert.equal(weekOf('2026-12-20', 1), '2026-12-14'); // Sunday ends a Monday week
  assert.equal(periodFor('week', '2026-12-16', 25), '2026-12-13');
  assert.equal(periodFor('week', '2026-12-16', 25, 1), '2026-12-14');
  assert.deepEqual(spanOf('week', '2026-12-14', 25), { from: '2026-12-14', to: '2026-12-20' });
  assert.equal(stepPeriod('week', '2026-12-14', -1), '2026-12-07');
  assert.equal(stepPeriod('week', '2026-12-28', 1), '2027-01-04');
  assert.equal(buckets('week', '2026-12-14', 25).length, 7);
  // the previous week, never a year earlier; the average is over up to 4 weeks with data
  assert.deepEqual(comparePeriods('week', '2026-12-14', 'prev', '2020-01-01', 25), ['2026-12-07']);
  assert.deepEqual(comparePeriods('week', '2026-12-14', 'avg', '2020-01-01', 25), ['2026-12-07', '2026-11-30', '2026-11-23', '2026-11-16']);
  assert.deepEqual(comparePeriods('week', '2026-12-14', 'avg', '2026-12-02', 25), ['2026-12-07', '2026-11-30']);
});
