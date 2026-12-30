import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { areaOnPaper, dayInBoth, siteAddress } from '../src/components/reports/briefText.ts';
import { comparedWords } from '../src/components/reports/comparedWords.ts';
import { fetchFile, megabytes, problemOf, sizeFromRange, sizeOf } from '../src/components/reports/download.ts';
import { fieldTestOf } from '../src/components/reports/fieldTest.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const answer = (body, init) => {
  globalThis.fetch = async () => new Response(body, init);
};
const get = (steps = []) => fetchFile('/x', (p) => steps.push(p), new AbortController().signal);

test('a file comes with its progress', async () => {
  answer('%PDF-1.4 x', { headers: { 'content-type': 'application/pdf', 'content-length': '10' } });
  const steps = [];
  const blob = await get(steps);
  assert.equal(blob.size, 10);
  assert.deepEqual(steps[0], { loaded: 0, total: 10 });
  assert.deepEqual(steps.at(-1), { loaded: 10, total: 10 });
});

test('an error or a web page is never handed over as a file', async () => {
  answer('{"detail":"Analysis raster output is unavailable"}', { status: 404, headers: { 'content-type': 'application/json' } });
  await assert.rejects(get(), { problem: 'gone' });
  answer('oops', { status: 500 });
  await assert.rejects(get(), { problem: 'not_made' });
  answer('<!doctype html>', { headers: { 'content-type': 'text/html' } });
  await assert.rejects(get(), { problem: 'not_made' });
  globalThis.fetch = async () => {
    throw new TypeError('network');
  };
  await assert.rejects(get(), { problem: 'offline' });
  assert.equal(problemOf(429), 'too_many');
});

test('a download that ends too early is not saved', async () => {
  answer('half', { headers: { 'content-type': 'application/zip', 'content-length': '10' } });
  await assert.rejects(get(), { problem: 'broken_off' });
});

test('the size of a file is read from a request for one byte', async () => {
  assert.equal(sizeFromRange('bytes 0-0/28530769'), 28530769);
  assert.equal(sizeFromRange('bytes 0-0/*'), null);
  assert.equal(sizeFromRange(null), null);
  answer('x', { status: 200 });
  assert.equal(await sizeOf('/x', new AbortController().signal), null);
  assert.equal(megabytes(28530769), '28.5');
  assert.equal(megabytes(60000), '0.06');
});

test('areas on paper: hectares, decimal and katha, and never 0 for a missing number', () => {
  const area = areaOnPaper({ area_m2: 2066645.44, area_hectares: 206.6645 });
  assert.equal(area.hectares, '206.7');
  assert.equal(area.local.en, '51,066 decimal, 30,892 katha');
  assert.equal(area.local.bn, '৫১,০৬৬ শতাংশ, ৩০,৮৯২ কাঠা');
  assert.equal(areaOnPaper({ area_hectares: 0 }).hectares, '0');
  assert.equal(areaOnPaper(null), null);
  assert.equal(areaOnPaper({ area_hectares: null }), null);
});

test('dates on paper are those of Bangladesh, in both languages', () => {
  assert.deepEqual(dayInBoth('2026-12-25T20:00:00Z'), { en: '26 December 2026', bn: '২৬ ডিসেম্বর ২০২৬' });
  assert.equal(dayInBoth('nonsense'), null);
  assert.equal(dayInBoth(undefined), null);
});

test('the address is printed only when other people can open it', () => {
  assert.equal(siteAddress('127.0.0.1:5199'), null);
  assert.equal(siteAddress('localhost:8000'), null);
  assert.equal(siteAddress('hydrolens.example'), 'hydrolens.example');
});

test('how much was compared says when radar did the rest', () => {
  const check = (quality, more = {}) => ({ data_quality: quality, before: { collection: 'sentinel-2-l2a' }, ...more });
  assert.match(comparedWords(check({ area_coverage_percent: 6.57 })).en, /^Only 7%/);
  assert.match(comparedWords(check({ area_coverage_percent: 96.3 })).en, /^96%/);
  assert.match(comparedWords(check({ area_coverage_percent: 56.3 }, { fusion: { used_sar: true } })).en, /Radar alone/);
  assert.match(comparedWords(check({ radar_valid_overlap_percent: 99.6 }, { before: { collection: 'sentinel-1-rtc' } })).en, /^Radar compared 100%/);
  assert.equal(comparedWords(check({})), null);
});

test('visits on the ground: every one is used or has a reason', () => {
  const sariakandi = fieldTestOf({
    max_time_delta_days: 5,
    counts: { field_verified_records: 3, used: 0, excluded_class: 1, excluded_time_or_missing_time: 1, excluded_without_valid_pixels: 1 },
    confusion_matrix: { true_positive: 0, true_negative: 0 },
  });
  assert.deepEqual(sariakandi, { visits: 3, used: 0, agree: 0, days: 5, notUsed: [{ why: 'other-day', count: 1 }, { why: 'not-seen', count: 1 }, { why: 'other-kind', count: 1 }] });
  const tested = fieldTestOf({ counts: { field_verified_records: 9, used: 9 }, confusion_matrix: { true_positive: 5, true_negative: 2, false_positive: 1, false_negative: 1 } });
  assert.equal(tested.agree, 7);
  assert.deepEqual(fieldTestOf(null).notUsed, []);
});
