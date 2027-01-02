import assert from 'node:assert/strict';
import test from 'node:test';
import { saveObservation } from '../src/components/community/saveObservation.ts';

test('repeated photo failures create only one observation', async () => {
  let created = 0;
  const create = async () => ({ id: String(++created) });
  const photo = new File(['image'], 'report.jpg');
  const ids = [];
  const upload = async (id) => {
    ids.push(id);
    if (ids.length < 3) throw new Error('offline');
  };
  let pending = null;
  for (let i = 0; i < 3; i++) pending = await saveObservation(pending, create, photo, upload);
  assert.equal(created, 1);
  assert.deepEqual(ids, ['1', '1', '1']);
  assert.equal(pending, null);
});

test('a refused photo says why', async () => {
  const reasons = [];
  const pending = await saveObservation(null, async () => ({ id: '7' }), new File(['x'], 'a.jpg'),
    async () => { throw new Error('The photo has too many pixels.'); }, (r) => reasons.push(r));
  assert.equal(pending, '7');
  assert.deepEqual(reasons, ['The photo has too many pixels.']);
});

import { observedAtIso } from '../src/components/community/observedAt.ts';

test('observed time: now for today, midday for an earlier day, always with an offset', () => {
  const now = new Date(2026, 11, 18, 9, 30, 5);
  const today = observedAtIso('2026-12-18', now);
  assert.match(today, /^2026-12-18T09:30:05[+-]\d\d:\d\d$/);
  assert.match(observedAtIso('2026-12-01', now), /^2026-12-01T12:00:00[+-]\d\d:\d\d$/);
});
