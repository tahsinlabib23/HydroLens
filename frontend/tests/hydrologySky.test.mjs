import test from 'node:test';
import assert from 'node:assert/strict';
import { dhakaHour, readForecast, wettestDay } from '../src/components/hydrology/sky/forecast.ts';
import { fillDays, isPeriod, newestFinalMonth, wettest } from '../src/components/hydrology/sky/rainDays.ts';

const hours = (n, from = Date.UTC(2026, 6, 1)) => Array.from({ length: n }, (_, i) => new Date(from + i * 3_600_000).toISOString().slice(0, 16));

test('the current hour is the one in Bangladesh', () => {
  assert.equal(dhakaHour(new Date('2026-06-30T18:20:00Z')), '2026-07-01T00:00');
  assert.equal(dhakaHour(new Date('2026-07-01T06:59:00Z')), '2026-07-01T12:00');
});

test('hours that have passed count neither for the day nor for the next 24 hours', () => {
  const time = hours(48);
  const hourly = { time, precipitation: time.map((_, i) => (i < 12 ? 5 : 1)), precipitation_probability: time.map((_, i) => (i < 12 ? 90 : 30)), cloud_cover: time.map(() => 50) };
  const forecast = readForecast(hourly, new Date('2026-07-01T06:10:00Z')); // noon in Dhaka
  assert.equal(forecast.days.length, 2);
  assert.deepEqual(forecast.days[0], { date: '2026-07-01', mm: 12, chance: 30, cloud: 50 });
  assert.deepEqual(forecast.next24, { mm: 24, chance: 30 });
  assert.equal(forecast.steps.length, 16);
  assert.equal(forecast.steps.filter((s) => s.past).length, 4);
  assert.equal(forecast.now, 4);
});

test('missing numbers stay unknown, they do not become zero', () => {
  const time = hours(24);
  const forecast = readForecast({ time, precipitation: time.map(() => null) }, new Date('2026-06-30T18:00:00Z'));
  assert.equal(forecast.days[0].mm, null);
  assert.equal(forecast.next24.mm, null);
  assert.equal(readForecast(undefined, new Date()), null);
  assert.equal(readForecast({ time: [] }, new Date()), null);
});

test('a forecast that is over has no "now" and nothing to come', () => {
  const time = hours(24);
  const forecast = readForecast({ time, precipitation: time.map(() => 1) }, new Date('2026-07-05T00:00:00Z'));
  assert.equal(forecast.now, null);
  assert.equal(forecast.next24.mm, null);
});

test('the wettest day needs at least a millimetre in all', () => {
  const day = (date, mm) => ({ date, mm, chance: 0, cloud: 0 });
  assert.equal(wettestDay([day('a', 0.3), day('b', 0.4)]), null);
  assert.equal(wettestDay([day('a', 2), day('b', 7), day('c', null)]).date, 'b');
});

test('days without a measurement stay in the row and stop the running total', () => {
  const day = (date_utc, mm) => ({ date_utc, center_cell_mm_day: mm, neighborhood_mean_mm_day: mm, neighborhood_min_mm_day: 0, neighborhood_max_mm_day: 9 });
  const all = fillDays([day('2026-09-01', 2), day('2026-09-03', 5)], '2026-09-01', '2026-09-04');
  assert.deepEqual(all.map((d) => d.mm), [2, null, 5, null]);
  assert.deepEqual(all.map((d) => d.sofar), [2, null, null, null]);
  assert.equal(wettest(all).date, '2026-09-03');
  assert.equal(wettest(fillDays([day('2026-09-01', 0)], null, null)), null);
  assert.deepEqual(fillDays([], null, null), []);
});

test('the suggested period is the month two months ago, also over new year', () => {
  assert.deepEqual(newestFinalMonth(new Date('2026-12-29T00:00:00Z')), { start: '2026-10-01', end: '2026-10-31' });
  assert.deepEqual(newestFinalMonth(new Date('2027-01-15T00:00:00Z')), { start: '2026-11-01', end: '2026-11-30' });
  assert.equal(isPeriod('2026-09-02', '2026-09-01'), false);
  assert.equal(isPeriod('2026-09-02', ''), false);
  assert.equal(isPeriod('2026-09-02', '2026-09-02'), true);
});

test('the rain of an hour is given at its end: a shower that is over does not count, one before midnight stays in its day', () => {
  const time = hours(48);
  const at = (stamp) => time.map((t) => (t === stamp ? 9 : 0));
  const noon = new Date('2026-07-01T06:20:00Z'); // 12:20 in Dhaka
  const over = readForecast({ time, precipitation: at('2026-07-01T12:00') }, noon); // fell from 11 to 12
  assert.equal(over.next24.mm, 0);
  const late = readForecast({ time, precipitation: at('2026-07-02T00:00') }, noon); // falls from 23 to 24
  assert.deepEqual(late.days.map((d) => d.mm), [9, 0]);
  const last = readForecast({ time, precipitation: at('2026-07-02T12:00') }, noon); // the 24th hour
  assert.equal(last.next24.mm, 9);
});

test('a forecast fetched yesterday does not call yesterday "today"', () => {
  const time = hours(72);
  const forecast = readForecast({ time, precipitation: time.map(() => 1) }, new Date('2026-07-01T19:00:00Z')); // 01:00 on 2 July
  assert.equal(forecast.today, '2026-07-02');
  assert.deepEqual(forecast.days.map((d) => d.date), ['2026-07-02', '2026-07-03']);
  assert.equal(forecast.steps.length, 16);
});
