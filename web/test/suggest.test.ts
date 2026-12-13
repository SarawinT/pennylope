import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchScore, nameMatches, normNote, suggest, type Past } from '../src/lib/suggest.ts';

const p = (note: string, key: string, date = '2026-12-01'): Past => ({ note: normNote(note), key, date });

test('notes are normalized', () => {
  assert.equal(normNote('  Lunch 120 (KFC)! '), 'lunch kfc');
  assert.equal(normNote('Ice-cream'), 'ice cream');
  assert.equal(normNote('ข้าวมันไก่ 50'), 'ข้าวมันไก่');
  assert.equal(normNote('120'), '');
});

test('match strength', () => {
  assert.equal(matchScore('dad', 'dad'), 4);
  assert.equal(matchScore('yogh', 'yoghurt'), 2);
  assert.equal(matchScore('youtube premium family share', 'youtube premium family'), 2);
  assert.equal(matchScore('bread', 'yoghurt bread'), 1);
  assert.equal(matchScore('spot fam', 'spotify family share'), 1);
  assert.equal(matchScore('gas', 'grab'), 0);
  assert.equal(matchScore('dadx', 'dad'), 0); // a typed word must be whole past words or their start
});

test('the category used most for the note wins, others follow', () => {
  const h = [
    ...Array.from({ length: 5 }, () => p('Dad', 'gifts')),
    p('dad', 'lending'), p('dad', 'lending'),
    p('Gas', 'transportation'),
  ];
  const s = suggest(h, 'dad', '2026-12-14');
  assert.deepEqual(s.map(x => x.key), ['gifts', 'lending']);
  assert.equal(s[0].uses, 5);
});

test('a recent habit beats an old one', () => {
  const h = [
    ...Array.from({ length: 3 }, () => p('coffee', 'food', '2023-01-01')),
    p('coffee', 'café', '2026-12-10'), p('coffee', 'café', '2026-12-12'),
  ];
  assert.equal(suggest(h, 'coffee', '2026-12-14')[0].key, 'café');
});

test('with no note, recently frequent categories', () => {
  const h = [
    p('', 'meal', '2026-12-13'), p('', 'meal', '2026-12-12'), p('', 'meal', '2026-12-10'),
    p('', 'café', '2026-12-13'),
    ...Array.from({ length: 9 }, () => p('', 'rent', '2026-08-01')), // too long ago
  ];
  assert.deepEqual(suggest(h, '', '2026-12-14').map(x => x.key), ['meal', 'café']);
  assert.deepEqual(suggest(h, '5', '2026-12-14').map(x => x.key), ['meal', 'café']);
});

test('nothing similar, nothing suggested', () => {
  assert.deepEqual(suggest([p('dad', 'gifts')], 'zzz', '2026-12-14'), []);
});

test('category names for notes with no history', () => {
  const names = ['Meal', 'Books', 'Transportation', 'Café', 'Food & Beverage'];
  assert.deepEqual(nameMatches('book', names), ['Books']);
  assert.deepEqual(nameMatches('transport bts', names), ['Transportation']);
  assert.deepEqual(nameMatches('lunch', names), ['Meal', 'Food & Beverage']);
  assert.deepEqual(nameMatches('coffee', names), ['Café']);
  assert.deepEqual(nameMatches('ข้าว', names), ['Meal', 'Food & Beverage']);
  assert.deepEqual(nameMatches('zz', names), []);
});
