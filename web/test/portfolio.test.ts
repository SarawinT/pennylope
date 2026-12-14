import { test } from 'node:test';
import assert from 'node:assert/strict';
import { portfolio } from '../src/data/portfolio.ts';
import type { Transaction } from '../src/types.ts';

let n = 0;
const tx = (date: string, amount: number, symbol: string, quantity = 0, price = 0, extra: Partial<Transaction> = {}): Transaction =>
  ({ id: String(++n), date, amount, account_id: 'a', category_id: 'c', symbol, quantity, price, created_at: n, ...extra });

test('average cost: a buy adds, a sell takes shares out at the average and realizes the rest', () => {
  const p = portfolio([
    tx('2025-01-01', 10000, 'AMD', 1, 100),
    tx('2025-02-01', 30000, 'AMD', 2, 150),
    // sells 1.5 of 3 shares (average 133.33) at 200: proceeds 300, basis 200
    tx('2025-03-01', -20000, 'AMD', 1.5, 200),
    tx('2025-03-01', 10000, 'AMD'), // "Sell Profit": no shares, not counted twice
  ]);
  assert.equal(p.open.length, 1);
  const h = p.open[0];
  assert.equal(h.shares, 1.5);
  assert.equal(h.cost, 20000);
  assert.ok(Math.abs(h.avgCost! - 133.3333) < 1e-3);
  assert.equal(h.realized, 10000);
  assert.equal(p.invested, 20000);
  assert.equal(p.realized, 10000);
});

test('selling everything closes the position; buying again starts a fresh cost', () => {
  const p = portfolio([
    tx('2025-01-01', 8068, 'AMD', 0.541041, 149.12),
    tx('2025-09-18', -8068, 'AMD', 0.541041, 154.56),
    tx('2026-01-12', 32000, 'AMD', 1.5497269, 206.488),
    tx('2024-06-01', 11583, 'GOLD', 0.043803, 2644.33),
    tx('2025-03-05', -11583, 'GOLD', 0.043803, 2913.24),
  ]);
  assert.deepEqual(p.open.map(h => [h.symbol, h.cost]), [['AMD', 32000]]);
  assert.deepEqual(p.closed.map(h => h.symbol), ['GOLD']);
  assert.equal(p.closed[0].shares, 0);
  assert.equal(p.closed[0].realized, Math.round(0.043803 * (2913.24 - 2644.33) * 100));
});

test('symbols without share counts are tracked by money in and out', () => {
  const p = portfolio([
    tx('2024-04-09', 250000, 'SCBSEMI(A)'),
    tx('2024-06-04', 400043, 'SCBSEMI(A)'),
    tx('2025-09-18', -250000, 'SCBSEMI(A)'),
    tx('2024-02-25', 200000, 'K-FIXEDPLUS-SSF'),
  ]);
  assert.deepEqual(p.open.map(h => [h.symbol, h.shares, h.cost, h.avgCost]), [['SCBSEMI(A)', null, 400043, null], ['K-FIXEDPLUS-SSF', null, 200000, null]]);
  assert.equal(p.invested, 600043);
});

test('until leaves out later trades; transfers and plain entries are ignored', () => {
  const list = [
    tx('2025-01-01', 10000, 'VOO', 0.2, 500),
    tx('2025-06-01', 20000, 'VOO', 0.4, 500),
    tx('2025-02-01', 55475, '', 0, 0, { transfer_id: 'x' }),
    tx('2025-02-01', 999, ''),
  ];
  assert.equal(portfolio(list, '2025-03-31').invested, 10000);
  assert.equal(portfolio(list).invested, 30000);
});

test('valuation: shares × price against cost, only for quotes in the account currency', async () => {
  const { valuation } = await import('../src/data/portfolio.ts');
  const p = portfolio([
    tx('2025-01-01', 30000, 'AMD', 2, 150),
    tx('2025-01-02', 10000, 'NVDA', 0.5, 200),
    tx('2025-01-03', 20000, 'SCB'),
    tx('2025-01-04', 5000, 'PTT', 1, 50),
  ]);
  const quotes = new Map([
    ['AMD', { symbol: 'AMD', price: 180, currency: 'USD', time: 0 }],
    ['PTT', { symbol: 'PTT', price: 33, currency: 'THB', time: 0 }], // wrong currency for this account
  ]);
  const v = valuation(p, quotes, 'USD');
  const amd = v.holdings.find(h => h.symbol === 'AMD')!;
  assert.equal(amd.value, 36000);
  assert.equal(amd.unrealized, 6000);
  assert.equal(v.holdings.find(h => h.symbol === 'NVDA')!.price, null);
  assert.equal(v.holdings.find(h => h.symbol === 'PTT')!.value, null);
  assert.equal(v.holdings.find(h => h.symbol === 'SCB')!.unrealized, null);
  assert.deepEqual([v.priced, v.value, v.pricedCost, v.unrealized], [1, 36000, 30000, 6000]);
});
