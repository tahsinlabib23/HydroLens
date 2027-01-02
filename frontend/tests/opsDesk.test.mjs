import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { setUiLang } from '../src/i18n/localise.ts';
import { countSteps, daysBetween, fileNumber, wayOf } from '../src/components/ops/cases/caseSteps.ts';
import { placeIn, scaleOf } from '../src/components/ops/cases/groundFrame.ts';
import { freshDraft, fromMark, fromReport, startFrom } from '../src/components/ops/cases/newCaseDraft.ts';
import { readSpot } from '../src/components/ops/cases/spotText.ts';
import { healthRows, setupRows } from '../src/components/ops/duties/healthRows.ts';
import { lastRun, placeCounts, runInWords } from '../src/components/ops/duties/pipelineRuns.ts';
import { kindOf, whatHappened } from '../src/components/ops/log/logText.ts';
import { queueAcross } from '../src/components/ops/river/queueLayout.ts';

afterEach(() => setUiLang('en'));

const event = (from, to, at, extra = {}) => ({ id: at, actor_name: 'A', actor_role: 'upazila_reviewer', from_status: from, to_status: to, agency: 'BWDB', officer: null, note: null, created_at: at, ...extra });

test('a typed spot is read with Bangla digits and refused outside Bangladesh', () => {
  assert.deepEqual(readSpot('২২.৩৩৫২, ৯১.৮৪৭৫'), { lat: 22.3352, lon: 91.8475 });
  assert.deepEqual(readSpot('22.3352 91.8475'), { lat: 22.3352, lon: 91.8475 });
  assert.equal(readSpot('  '), null);
  assert.equal(readSpot('91.8475, 22.3352'), 'outside');
  assert.equal(readSpot('near the bridge'), 'not_two_numbers');
});

test('the way of a case holds the present round only', () => {
  const way = wayOf([
    event(null, 'open', '1'),
    event('open', 'assigned', '2', { officer: 'Rahima' }),
    event('assigned', 'assigned', '3', { note: 'a note' }),
    event('assigned', 'field_verified', '4'),
    event('field_verified', 'assigned', '5'),
  ]);
  assert.deepEqual(Object.keys(way.reached).sort(), ['assigned', 'open']);
  assert.equal(way.reached.assigned.id, '5');
  assert.equal(way.rounds, 1);
  const again = wayOf([event(null, 'open', '1'), event('open', 'false_alarm', '2'), event('false_alarm', 'open', '3')]);
  assert.deepEqual([Object.keys(again.reached), again.rounds], [['open'], 2]);
});

test('days, file numbers and counts', () => {
  assert.equal(daysBetween('2026-12-01T00:00:00Z', Date.parse('2026-12-03T23:00:00Z')), 2);
  assert.equal(fileNumber('16620276-9221-4f45'), '16620276');
  assert.equal(countSteps([{ status: 'open' }, { status: 'open' }, { status: 'resolved' }]).open, 2);
});

test('a new case takes its facts from the mark, and keeps a title typed by hand', () => {
  const mark = { index: 4, kind: 'loss', areaM2: 68908 };
  const filled = fromMark(freshDraft({ id: 'chaktai' }), mark, { lat: 22.335, lng: 91.847 });
  assert.deepEqual([filled.category, filled.areaHa, filled.spot, filled.picked], ['water_to_land', 6.8908, '22.33500, 91.84700', '4']);
  const own = fromMark({ ...freshDraft({ id: 'chaktai' }), title: 'Mine', ownTitle: true }, mark, { lat: 22.335, lng: 91.847 });
  assert.equal(own.title, 'Mine');
  assert.deepEqual([startFrom(filled, 'other').spot, startFrom(filled, 'other').title], ['', '']);
});

test('a field report brings its place, kind and words, and leaves nothing behind when another start is chosen', () => {
  const report = { id: '643f5f4d-dc4c', category: 'bank_erosion', note: '20 metres fell', status: 'field_verified', created_at: '2026-12-26T06:00:00Z', geometry_json: { type: 'Point', coordinates: [89.637, 24.838] } };
  const draft = fromReport(startFrom(freshDraft({ id: 'sariakandi' }), 'report'), report);
  assert.deepEqual([draft.category, draft.spot, draft.areaHa], ['bank_erosion', '24.83800, 89.63700', null]);
  assert.match(draft.notes, /643F5F4D.*20 metres fell/);
  assert.equal(startFrom(draft, 'other').notes, '');
  // also when the official has corrected the words of the report, and the official's own words stay
  const corrected = { ...draft, notes: `Call the chairman first\n${draft.notes.replace('metres', 'm')}` };
  assert.equal(startFrom(corrected, 'other').notes, 'Call the chairman first');
});

test('the middle of the ground picture is the spot, and its scale is a round length', () => {
  const frame = { lat: 24.8, lon: 89.6, metres: 1800, width: 320, height: 250 };
  const [x, y] = placeIn(frame, 89.6, 24.8);
  assert.ok(Math.abs(x - 160) < 1e-6 && Math.abs(y - 125) < 1e-6);
  assert.equal(scaleOf(frame).metres, 500);
});

test('places without a check are counted, unknown ones keep their short name', () => {
  const places = placeCounts([{ id: 'a', label: 'A', center: [24, 89] }, { id: 'b', label: 'B', center: [23, 90] }], { a: 0, b: 2, old_place: 1 });
  assert.deepEqual(places.map((p) => [p.label, p.checks, p.at !== null]), [['B', 2, true], ['old place', 1, false], ['A', 0, true]]);
});

test('runs are told by their numbers, not by the sentence of the server', () => {
  const run = { id: '1', kind: 'scheduled_satellite_check', status: 'completed', created_at: '', summary_json: { pilots_checked: 11, saved_analyses_by_pilot: { a: 2, b: 1 }, note: 'all 5 pilots' } };
  assert.equal(runInWords(run).result, '11 places, 3 saved checks');
  assert.equal(lastRun([run], 'closed_loop_retrain_check'), null);
  assert.equal(lastRun(undefined, run.kind), null);
});

test('the log says what happened, in both languages', () => {
  const entry = (action, target_type, detail_json) => ({ id: '1', actor_role: 'agency_admin', actor_name: 'A', actor_username: 'a', action, target_type, target_id: '1', detail_json, created_at: '' });
  assert.equal(whatHappened(entry('change_account', 'account', { username: 'rahima', active: false })), 'Blocked the account rahima');
  assert.equal(whatHappened(entry('update_case', 'encroachment_case', { status: 'assigned', assigned_officer: 'Kamal' })), 'Assigned: Kamal');
  assert.equal(whatHappened(entry('update_case', 'encroachment_case', { note: 'x' })), 'Wrote a note');
  assert.equal(whatHappened(entry('save_watch_zones', 'region', { zones: 1 })), 'Saved 1 watch zone');
  assert.equal(whatHappened(entry('something_new', 'region', null)), 'something new');
  assert.deepEqual(['encroachment_case', 'account', 'region'].map((target_type) => kindOf({ target_type })), ['cases', 'accounts', 'data']);
  setUiLang('bn');
  assert.equal(whatHappened(entry('login', 'account', {})), 'লগইন করেছেন');
});

test('the health report follows the server on what needs attention', () => {
  const health = {
    problems: ['Weekly refresh: never run', 'Map file rivers.pmtiles is missing', 'Model models/x.pt is missing', 'No database backup yet'],
    refresh: { state: 'never_run', steps: {} },
    maps: { 'bangladesh.pmtiles': { state: 'ok', size_mb: 192.5 }, 'rivers.pmtiles': { state: 'missing', size_mb: null, season: null } },
    models: { manifest: true, files: [{ file: 'models/x.pt', state: 'missing' }, { file: 'models/y.pt', state: 'match' }] },
    backup: null,
  };
  const rows = Object.fromEntries(healthRows(health).map((row) => [row.id, row]));
  assert.deepEqual(Object.values(rows).map((row) => row.well), [false, true, false, false, false]);
  assert.equal(rows.models.state, '1 of 2 in place');
  assert.deepEqual(rows.models.files, ['models/x.pt: missing']);
  assert.ok(setupRows({}).every((row) => row.well === null));
});

test('the words of the false alarm stay above the river, however many cases wait', () => {
  for (const n of [0, 1, 12, 60]) {
    const plan = queueAcross(1440, { open: n, assigned: 1, field_verified: 1, resolved: n, false_alarm: 1 });
    const { left, top } = plan.pools.false_alarm.label;
    const under = plan.arms[0].points.filter((p) => p.x >= left && p.x <= left + 190);
    assert.ok(Math.min(...under.map((p) => p.y - p.half)) > top + 50);
  }
});

test('the false alarm keeps room for its words on a narrow page', () => {
  for (const width of [720, 768, 1024]) {
    const plan = queueAcross(width, { open: 1, assigned: 1, field_verified: 1, resolved: 1, false_alarm: 1 });
    assert.ok(plan.pools.false_alarm.label.width >= 170, `${width}: ${plan.pools.false_alarm.label.width}`);
  }
});
