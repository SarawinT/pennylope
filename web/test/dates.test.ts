// Date fields read and write YYYY-MM-DD only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tidyDate } from '../src/lib/dates.ts';

test('typed dates are tidied to YYYY-MM-DD', () => {
  assert.equal(tidyDate('2026-12-15'), '2026-12-15');
  assert.equal(tidyDate(' 2026-1-5 '), '2026-01-05');
  assert.equal(tidyDate('2026/01/05'), '2026-01-05');
  assert.equal(tidyDate('20260105'), '2026-01-05');
  assert.equal(tidyDate(''), '');
});

test('dates that do not exist are refused', () => {
  assert.equal(tidyDate('2026-02-30'), null);
  assert.equal(tidyDate('2026-13-01'), null);
  assert.equal(tidyDate('12/15/2026'), null);
  assert.equal(tidyDate('tomorrow'), null);
});
