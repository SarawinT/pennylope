import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksLikeToken, tokenFrom } from '../src/lib/pairing.ts';

test('a pasted pairing link gives its token', () => {
  assert.equal(tokenFrom('https://192.168.1.20:8443/#pair=3fa9c0de'), '3fa9c0de');
  assert.equal(tokenFrom('  https://pc.local:8443/?x=1#pair=abc-123  '), 'abc-123');
});

test('a bare token is kept as it is', () => {
  assert.equal(tokenFrom(' 3fa9c0de '), '3fa9c0de');
  assert.ok(looksLikeToken('3fa9c0de'));
});

test('other text is not a token', () => {
  assert.ok(!looksLikeToken(tokenFrom('https://192.168.1.20:8443/')));
  assert.ok(!looksLikeToken('my token'));
});
