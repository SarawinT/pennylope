// Budgeting months must match the server's rule (internal/store/period.go).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampStartDay, periodEnd, periodOf, periodStart } from '../src/lib/period.ts';

test('calendar months (start day 1)', () => {
  assert.equal(periodStart('2026-02', 1), '2026-02-01');
  assert.equal(periodEnd('2026-02', 1), '2026-02-28');
  assert.equal(periodEnd('2028-02', 1), '2028-02-29');
  assert.equal(periodOf('2026-12-31', 1), '2026-12');
});

test('a late start day names the month after the one it starts in', () => {
  // 25 Nov – 24 Dec is December
  assert.equal(periodStart('2026-12', 25), '2026-11-25');
  assert.equal(periodEnd('2026-12', 25), '2026-12-24');
  assert.equal(periodOf('2026-12-13', 25), '2026-12');
  assert.equal(periodOf('2026-12-25', 25), '2027-01');
  assert.equal(periodOf('2026-11-25', 25), '2026-12');
  // across the year
  assert.equal(periodStart('2027-01', 25), '2026-12-25');
});

test('an early start day keeps the month it starts in', () => {
  // 5 Dec – 4 Jan is December
  assert.equal(periodStart('2026-12', 5), '2026-12-05');
  assert.equal(periodEnd('2026-12', 5), '2027-01-04');
  assert.equal(periodOf('2027-01-04', 5), '2026-12');
  assert.equal(periodOf('2027-01-05', 5), '2027-01');
});

test('every day belongs to exactly the period that contains it', () => {
  for (const d of [2, 10, 15, 16, 25, 28]) {
    for (let t = new Date(2026, 0, 1); t < new Date(2027, 1, 1); t.setDate(t.getDate() + 1)) {
      const s = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
      const m = periodOf(s, d);
      assert.ok(periodStart(m, d) <= s && s <= periodEnd(m, d), `${s} with start day ${d} is in ${m}`);
    }
  }
});

test('the setting is clamped to 1–28', () => {
  assert.equal(clampStartDay(undefined), 1);
  assert.equal(clampStartDay('25'), 25);
  assert.equal(clampStartDay('31'), 28);
  assert.equal(clampStartDay('0'), 1);
  assert.equal(clampStartDay('x'), 1);
});
