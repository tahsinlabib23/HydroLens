import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { load } from './helpers/load.mjs';

globalThis.window ??= new EventTarget();
const { api, ApiError } = await load('api/client.ts');
const jobs = await load('api/jobs.ts');

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const answer = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

test('two parts of the page that ask the same question share one request', async () => {
  let asked = 0;
  globalThis.fetch = async () => {
    asked += 1;
    return answer([{ id: 'sariakandi' }]);
  };
  const [one, two] = await Promise.all([api.getRegions(), api.getRegions()]);
  assert.equal(asked, 1);
  assert.deepEqual(one, two);
  await api.getRegions(); // a later question is a new one
  assert.equal(asked, 2);
});

test('a lost connection and a refused request give readable messages, never an empty result', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  await assert.rejects(api.getRegions(), (e) => e.status === 0 && e.code === 'offline' && /connection/.test(e.message));

  globalThis.fetch = async () => answer({ detail: 'too_many' }, 429);
  await assert.rejects(api.getRegions(), (e) => e.status === 429 && /try again later/.test(e.message));

  globalThis.fetch = async () => answer('<html>Bad gateway</html>', 502);
  await assert.rejects(api.getRegions(), (e) => e.status === 502);
});

test('a session that has ended is announced, so the page can ask for the login', async () => {
  let ended = 0;
  window.addEventListener('login-ended', () => (ended += 1), { once: true });
  globalThis.fetch = async () => answer({ detail: 'login_required' }, 401);
  await assert.rejects(api.getOpsOverview());
  assert.equal(ended, 1);
});

/** A server whose job goes through the given states, one per question. */
const jobServer = (states) => {
  let turn = 0;
  globalThis.fetch = async () => {
    const next = states[Math.min(turn++, states.length - 1)];
    if (next instanceof Error) throw next;
    return next instanceof Response ? next.clone() : answer({ id: 'j1', progress: 0, message: '', ...next });
  };
  return () => turn;
};

test('a job is finished only when the server says so', async () => {
  jobServer([{ state: 'queued' }, { state: 'running', progress: 40, message: 'Reading images' }, { state: 'complete', progress: 100, result_json: { analysis_id: 'a1' } }]);
  const seen = [];
  const done = await jobs.waitForJob('j1', { every: 1, onProgress: (j) => seen.push(j.progress) });
  assert.equal(done.result_json.analysis_id, 'a1');
  assert.deepEqual(seen, [0, 40, 100]);
});

test('a short break in the connection does not end the wait, a failed or unknown job does', async () => {
  jobServer([new TypeError('Failed to fetch'), new TypeError('Failed to fetch'), { state: 'complete' }]);
  assert.equal((await jobs.waitForJob('j1', { every: 1 })).state, 'complete');

  jobServer([{ state: 'failed', error: 'No cloud-free image was found.' }]);
  await assert.rejects(jobs.waitForJob('j1', { every: 1 }), /No cloud-free image/);

  const asked = jobServer([answer({ detail: 'Job not found' }, 404)]);
  await assert.rejects(jobs.waitForJob('j1', { every: 1 }), /Job not found/);
  assert.equal(asked(), 1);
});

test('leaving the page stops the asking', async () => {
  const stop = new AbortController();
  const asked = jobServer([{ state: 'running', progress: 10 }]);
  const waiting = jobs.waitForJob('j1', { every: 1, signal: stop.signal, onProgress: () => stop.abort() });
  await assert.rejects(waiting, (e) => e instanceof jobs.StoppedWaiting);
  assert.equal(asked(), 1);
});

test('a job that takes too long says that it goes on without us', async () => {
  jobServer([{ state: 'running' }]);
  await assert.rejects(jobs.waitForJob('j1', { every: 1, giveUpAfter: 3 }), (e) => e instanceof jobs.JobFailed && /continues on the server/.test(e.message));
});

test('ApiError keeps the code and the status', () => {
  const e = new ApiError('words', 'code', 409);
  assert.deepEqual([e.message, e.code, e.status], ['words', 'code', 409]);
});

test('a question asked after a change is never answered with what was asked before it', async () => {
  let saved = 'new';
  const open = [];
  globalThis.fetch = (url, init) => {
    if (init?.method === 'PATCH') {
      saved = 'reviewed';
      return Promise.resolve(answer({ id: 'r1' }));
    }
    const then = saved;
    return new Promise((resolve) => open.push(() => resolve(answer([{ id: 'r1', status: then }]))));
  };
  const before = api.getObservations('sariakandi');
  await api.reviewObservation('r1', 'reviewed');
  const after = api.getObservations('sariakandi');
  open[0]();
  assert.equal((await before)[0].status, 'new');
  const third = api.getObservations('sariakandi'); // the older answer must not end the sharing of the newer question
  assert.equal(open.length, 2);
  open[1]();
  assert.equal((await after)[0].status, 'reviewed');
  assert.equal((await third)[0].status, 'reviewed');
});
