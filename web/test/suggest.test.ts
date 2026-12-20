import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchScore, nameMatches, normNote, noteSuggestions, suggest, type Past, type PastEntry } from '../src/lib/suggest.ts';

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

const e = (note: string, key: string, amount: number, date: string): PastEntry => ({ note, key, amount, cur: 'THB', date });
const T = '2026-12-16';
const notes = [
  e('Claude Pro', 'bills', 75268, '2026-12-03'), e('Claude Pro', 'bills', 75000, '2026-11-03'), e('claude pro', 'bills', 74000, '2026-10-03'),
  e('Water Bill', 'bills', 5400, '2026-12-08'), e('Water bill', 'bills', 6100, '2026-11-08'),
  e('Curry', 'restaurants', 27600, '2026-12-08'),
  e('Coffee', 'cafe', 6500, '2025-01-10'),
  e('Dune 3', 'movies', 24000, '2026-12-15'), e('Dune 2', 'movies', 22000, '2024-03-01'),
  e('Toilet Cleaner', 'home', 5400, '2026-12-01'), e('Toilet Cleaner', 'home', 5400, '2026-11-01'), e('Toilet Cleaner', 'home', 5400, '2026-10-01'),
];

test('past notes that start with what is typed come first, then word starts', () => {
  // a note starting with it beats one where a later word does, however often that one was used
  assert.deepEqual(noteSuggestions(notes, 'c', T).map(s => s.note), ['Claude Pro', 'Curry', 'Coffee', 'Toilet Cleaner']);
  assert.deepEqual(noteSuggestions(notes, 'pro', T).map(s => s.note), ['Claude Pro']); // a later word
  assert.deepEqual(noteSuggestions(notes, 'cl pr', T).map(s => s.note), ['Claude Pro']);
  assert.deepEqual(noteSuggestions(notes, 'dune', T).map(s => s.note), ['Dune 3', 'Dune 2']); // numbers kept apart
  assert.deepEqual(noteSuggestions(notes, 'xyz', T), []);
});

test('a note carries its latest use: as written then, with that amount and category', () => {
  const [s] = noteSuggestions(notes, 'water', T);
  assert.deepEqual(s, { note: 'Water Bill', key: 'bills', amount: 5400, cur: 'THB', last: '2026-12-08', uses: 2, card: '' });
  assert.equal(noteSuggestions(notes, 'claude', T)[0].amount, 75268);
});

test('a note carries the card it was paid with last time', () => {
  const paid = [{ note: 'Shoes', key: 'shopping', amount: 120000, cur: 'THB', date: '2026-12-01', card: 'k1' },
    { note: 'Shoes', key: 'shopping', amount: 99000, cur: 'THB', date: '2026-11-01' }];
  assert.equal(noteSuggestions(paid, 'sho', T)[0].card, 'k1');
  assert.equal(noteSuggestions([...paid, { note: 'shoes', key: 'shopping', amount: 50000, cur: 'THB', date: '2026-12-10' }], 'sho', T)[0].card, '');
});

test('with nothing typed: notes used at least twice lately', () => {
  assert.deepEqual(noteSuggestions(notes, '', T).map(s => s.note), ['Claude Pro', 'Water Bill', 'Toilet Cleaner']);
  assert.deepEqual(noteSuggestions(notes, '  ', T, 1).map(s => s.note), ['Claude Pro']);
});

test('thai notes', () => {
  const th = [e('ฆาตกรมนุษย์กบ 3', 'books', 39500, '2026-12-13'), e('ข้าวมันไก่', 'meal', 5000, '2026-12-01')];
  assert.deepEqual(noteSuggestions(th, 'ฆาต', T).map(s => s.note), ['ฆาตกรมนุษย์กบ 3']);
});
