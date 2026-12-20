import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardStatus, dueOf, spentOn, startPaidUntil, statementOf } from '../src/lib/cards.ts';

test('a statement runs from the day after one closing day to the next', () => {
  assert.deepEqual(statementOf('2026-12-20', 15), { from: '2026-12-16', to: '2027-01-15' });
  assert.deepEqual(statementOf('2026-12-15', 15), { from: '2026-11-16', to: '2026-12-15' });
  assert.deepEqual(statementOf('2026-12-16', 15), { from: '2026-12-16', to: '2027-01-15' });
});

test('a closing day past the end of the month closes on its last day', () => {
  assert.deepEqual(statementOf('2027-02-10', 31), { from: '2027-02-01', to: '2027-02-28' });
  assert.deepEqual(statementOf('2027-03-05', 31), { from: '2027-03-01', to: '2027-03-31' });
  assert.deepEqual(statementOf('2027-03-01', 30), { from: '2027-03-01', to: '2027-03-30' });
});

test('payment is due on the next due day after the statement closes', () => {
  assert.equal(dueOf('2026-12-15', 3), '2027-01-03'); // closes the 15th, due the 3rd of next month
  assert.equal(dueOf('2026-12-05', 25), '2026-12-25'); // closes the 5th, due the 25th of the same month
  assert.equal(dueOf('2026-12-15', 15), '2027-01-15');
  assert.equal(dueOf('2027-01-31', 30), '2027-02-28');
});

const tx = (date: string, amount: number, card_id = 'k') => ({ date, amount, card_id });
const txs = [
  tx('2026-11-10', -100000), // an older statement
  tx('2026-11-20', -50000), tx('2026-12-01', -25000), tx('2026-12-02', 5000), // last statement, with a refund
  tx('2026-12-18', -12000), // this cycle
  tx('2026-12-18', -99900, ''), // not on the card
  { date: '2026-12-19', amount: -1000, card_id: 'k', transfer_id: 'x' }, // a transfer never counts
];

test("a card's spending: expenses add, refunds take off, other transactions don't count", () => {
  assert.deepEqual(spentOn(txs, 'k', '2026-11-16', '2026-12-15'), { total: 70000, n: 3 });
});

test('where a card stands: running and last statements, what is owed, the limit used', () => {
  const card = { id: 'k', close_day: 15, due_day: 3, credit_limit: 1000000, paid_until: '2026-11-15' };
  const s = cardStatus(card, txs, '2026-12-20');
  assert.deepEqual([s.current.from, s.current.to, s.current.total], ['2026-12-16', '2027-01-15', 12000]);
  assert.deepEqual([s.last.from, s.last.to, s.last.due, s.last.total, s.last.paid], ['2026-11-16', '2026-12-15', '2027-01-03', 70000, false]);
  assert.equal(s.closed[1].paid, true);
  assert.equal(s.closed[1].total, 100000);
  assert.equal(s.owed, 82000);
  assert.equal(s.used, 0.082);
  assert.equal(s.toDue, 14);
  assert.equal(s.unpaid, true);
  // marked paid: only this cycle is owed
  const paid = cardStatus({ ...card, paid_until: '2026-12-15' }, txs, '2026-12-20');
  assert.equal(paid.last.paid, true);
  assert.equal(paid.unpaid, false);
  assert.equal(paid.owed, 12000);
});

test("a new card counts older statements as paid, and the last one once it's past due", () => {
  assert.equal(startPaidUntil(15, 3, '2026-12-20'), '2026-11-15'); // the Dec 15 statement is due Jan 3: not yet
  assert.equal(startPaidUntil(15, 3, '2027-01-10'), '2026-12-15');
});
