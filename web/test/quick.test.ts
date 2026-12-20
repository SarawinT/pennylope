import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuick } from '../src/lib/quick.ts';

const T = '2026-12-14'; // a Monday
const q = (s: string, acc: { id: string; name: string }[] = []) => {
  const r = parseQuick(s, T, acc);
  return [r.amount, r.note, r.date, r.income, r.account];
};

test('amount and note, either order', () => {
  assert.deepEqual(q('lunch 120'), [120, 'lunch', T, false, '']);
  assert.deepEqual(q('120 lunch'), [120, 'lunch', T, false, '']);
  assert.deepEqual(q('coffee ฿85.50'), [85.5, 'coffee', T, false, '']);
  assert.deepEqual(q('rent 9,500 baht'), [9500, 'rent', T, false, '']);
  assert.deepEqual(q('phone 1.2k'), [1200, 'phone', T, false, '']);
  assert.deepEqual(q('lunch 120+58'), [178, 'lunch', T, false, '']);
});

test('numbers in the note stay there; the last number is the price', () => {
  assert.deepEqual(q('7-11 85'), [85, '7-11', T, false, '']);
  assert.deepEqual(q('book vol 3 395'), [395, 'book vol 3', T, false, '']);
});

test('income with a plus sign', () => {
  assert.deepEqual(q('+42000 salary'), [42000, 'salary', T, true, '']);
});

test('dates', () => {
  assert.equal(parseQuick('grab 85 yesterday', T).date, '2026-12-13');
  assert.equal(parseQuick('grab 85 yesterday', T).note, 'grab');
  assert.equal(parseQuick('grab 85 yesterday', T).dateText, 'yesterday');
  assert.equal(parseQuick('taxi 80 2 days ago', T).date, '2026-12-12');
  assert.equal(parseQuick('taxi 80 2 days ago', T).amount, 80);
  assert.equal(parseQuick('dinner 300 fri', T).date, '2026-12-11');
  assert.equal(parseQuick('dinner 300 last monday', T).date, '2026-12-07');
  assert.equal(parseQuick('dinner 300 monday', T).date, T);
  assert.equal(parseQuick('gift 500 dec 3', T).date, '2026-12-03');
  assert.equal(parseQuick('gift 500 3 dec', T).date, '2026-12-03');
  assert.equal(parseQuick('gift 500 3 dec', T).amount, 500);
  assert.equal(parseQuick('flight 4200 25 dec', T).date, '2025-12-25'); // not ahead of today
  assert.equal(parseQuick('x 1 2026-12-01', T).date, '2026-12-01');
});

test('thai', () => {
  assert.deepEqual(q('ข้าวมันไก่ 50 เมื่อวาน'), [50, 'ข้าวมันไก่', '2026-12-13', false, '']);
  assert.deepEqual(q('ข้าว50บาท'), [50, 'ข้าว', T, false, '']);
});

test('an account named in the text', () => {
  const acc = [{ id: 'a1', name: 'My Money' }, { id: 'a2', name: 'Wallet' }];
  assert.deepEqual(q('taxi 80 wallet', acc), [80, 'taxi', T, false, 'a2']);
  assert.deepEqual(q('lunch 120 from my money', acc), [120, 'lunch', T, false, 'a1']);
});

test('no amount', () => {
  assert.deepEqual(q('lunch'), [null, 'lunch', T, false, '']);
});

test('paid with a credit card: its name, or just "card"', () => {
  const acc = [{ id: 'a1', name: 'My Money' }], cards = [{ id: 'k1', name: 'KTC' }, { id: 'k2', name: 'KBank Visa' }];
  const c = (s: string) => { const r = parseQuick(s, T, acc, cards); return [r.amount, r.note, r.card, r.account]; };
  assert.deepEqual(c('shoes 1200 ktc'), [1200, 'shoes', 'k1', '']);
  assert.deepEqual(c('lunch 120 with kbank visa'), [120, 'lunch', 'k2', '']);
  assert.deepEqual(c('grab 85 card'), [85, 'grab', '*', '']);
  assert.deepEqual(c('ข้าว 50 บัตร'), [50, 'ข้าว', '*', '']);
  assert.deepEqual(c('ของ 300 รูดบัตร'), [300, 'ของ', '*', '']);
  assert.deepEqual(c('taxi 80 by credit card from my money'), [80, 'taxi', '*', 'a1']);
  assert.deepEqual(c('cardigan 900'), [900, 'cardigan', '', '']); // a word that starts with "card" is just a note
  assert.deepEqual(c('lunch 120'), [120, 'lunch', '', '']);
});
