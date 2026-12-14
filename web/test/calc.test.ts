import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calc, hasOp, parseDecimal } from '../src/lib/calc.ts';

test('plain numbers, with separators and currency signs', () => {
  assert.equal(calc('120'), 120);
  assert.equal(calc('1,500.50'), 1500.5);
  assert.equal(calc('฿ 99'), 99);
  assert.equal(calc('.5'), 0.5);
});

test('sums with normal precedence', () => {
  assert.equal(calc('10+10'), 20);
  assert.equal(calc('120x3'), 360);
  assert.equal(calc('1,500/4'), 375);
  assert.equal(calc('2+3×4'), 14);
  assert.equal(calc('100−20÷4'), 95);
  assert.equal(calc('-5+10'), 5);
});

test('a trailing operator is ignored; rounding to cents', () => {
  assert.equal(calc('50+'), 50);
  assert.equal(calc('10/3'), 3.33);
});

test('junk is NaN', () => {
  assert.ok(Number.isNaN(calc('')));
  assert.ok(Number.isNaN(calc('abc')));
  assert.ok(Number.isNaN(calc('1/0')));
  assert.equal(calc('5++'), 5); // trailing operators dropped
});

test('hasOp tells a sum from a number', () => {
  assert.ok(hasOp('10+10'));
  assert.ok(hasOp('3 × 4'));
  assert.ok(!hasOp('-10'));
  assert.ok(!hasOp('1,500'));
});

test('parseDecimal keeps full precision for share counts and prices', () => {
  assert.equal(parseDecimal('0.0817307'), 0.0817307);
  assert.equal(parseDecimal('1,088.448'), 1088.448);
  assert.equal(parseDecimal(' '), 0);
  assert.ok(Number.isNaN(parseDecimal('12abc')));
  assert.ok(Number.isNaN(parseDecimal('-3')));
});
