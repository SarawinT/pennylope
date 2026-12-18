import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fxSymbol, netWorth } from '../src/lib/networth.ts';

test('accounts add up in the main currency, biggest first, with their shares', () => {
  const { rows, total, missing } = netWorth([
    { id: 'cash', currency: 'THB', worth: 16877336 },
    { id: 'port-usd', currency: 'USD', worth: 495548 },
    { id: 'port-thb', currency: 'THB', worth: 2850207 },
  ], 'THB', new Map([['USD', 34.5]]));
  assert.deepEqual(rows.map(r => r.id), ['port-usd', 'cash', 'port-thb']);
  assert.equal(rows[0].inMain, Math.round(495548 * 34.5)); // $4,955.48 → ฿170,964.06
  assert.equal(total, 16877336 + 17096406 + 2850207);
  assert.ok(Math.abs(rows.reduce((s, r) => s + r.share, 0) - 1) < 1e-9);
  assert.deepEqual(missing, []);
});

test('a currency with no rate is listed and left out of the total', () => {
  const { rows, total, missing } = netWorth([
    { id: 'cash', currency: 'THB', worth: 100000 },
    { id: 'eur', currency: 'EUR', worth: 5000 },
  ], 'THB', new Map());
  assert.equal(total, 100000);
  assert.deepEqual(missing, ['EUR']);
  assert.equal(rows[1].inMain, null);
  assert.equal(rows[1].share, 0);
  assert.equal(rows[0].share, 1);
});

test('an account below zero lowers the total but takes no share', () => {
  const { rows, total } = netWorth([{ id: 'cash', currency: 'THB', worth: 100000 }, { id: 'card', currency: 'THB', worth: -20000 }], 'THB', new Map());
  assert.equal(total, 80000);
  assert.deepEqual(rows.map(r => r.share), [1, 0]);
});

test('currency pairs are named as the price service does', () => {
  assert.equal(fxSymbol('USD', 'THB'), 'USDTHB=X');
});

test('hidden amounts keep only the currency sign', async () => {
  const { money, short, setAmountsHidden } = await import('../src/lib/money.ts');
  setAmountsHidden(true);
  try {
    assert.equal(money(1234567, 'THB'), '฿•••••');
    assert.equal(money(-500, 'USD', { sign: true }), '$•••••');
    assert.equal(short(12000), '•••');
  } finally { setAmountsHidden(false); }
  assert.equal(money(1234567, 'THB'), '฿12,345.67');
});
