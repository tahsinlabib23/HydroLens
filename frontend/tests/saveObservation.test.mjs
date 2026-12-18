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
