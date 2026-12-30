import test from 'node:test';
import assert from 'node:assert/strict';
import { setUiLang } from '../src/i18n/localise.ts';
import { LEVEL_COLOURS, MAP_COLOURS, checkLegend, layerCatalog, markOf } from '../src/components/map/layerCatalog.ts';
import { bankRiskReasons, cardFor, hoverText, spotArea } from '../src/components/map/featureCards.ts';

const check = { id: 'a1', before: { datetime: '2026-01-10T04:30:00Z' }, after: { datetime: '2026-11-20T04:30:00Z' } };

/** One shape of every kind, with the properties the server sends (as in its own answers and build scripts). */
const TYPICAL = {
  'water-loss': [{ class: 'possible_water_to_land_change', feature_role: 'candidate_parent', source_pixel_count: 131, area_m2: 14242.98, area_hectares: 1.4243, area_decimal_estimate: 351.94, area_katha_estimate: 212.9, _cw_idx: 7 }, { check, module: 'charlife' }],
  'new-water': [{ class: 'possible_new_water_extent', feature_role: 'candidate_parent', source_pixel_count: 2, area_m2: 217.45, area_hectares: 0.0217, _cw_idx: 8 }, { check, module: 'canalwatch' }],
  detail: [{ class: 'possible_bare_or_built_fill', feature_role: 'candidate_subclass', area_hectares: 0.6415, _cw_idx: 9 }, { check }],
  'high-vv': [{ class: 'possible_high_vv_structure_backscatter_change', feature_role: 'proxy_overlay', area_m2: 398.89 }, { check }],
  'ml-prob': [{ predicted_class: 'vegetation_blockage', probability: 0.781, model_mode: 'experimental_physics_bootstrap_uncalibrated', analysis_id: 'a1', area_m2: 5200 }, {}],
  waterway: [{ waterway: 'canal', name: 'কল্যাণপুর খাল', name_en: 'Kallayanpur Khal', width: '17', tunnel: 'culvert' }, {}],
  'osm-waterways': [{ waterway: 'river', name: 'যমুনা নদী', name_en: 'Jamuna River' }, {}],
  'osm-wetlands': [{ name: 'আড়িয়াল বিল', name_en: 'Arial Beel', wetland: 'marsh', landuse: null, area_km2: 9.4564, clipped_to_pilot_aoi: true, reference_url: 'https://www.openstreetmap.org/way/1072043422' }, {}],
  'real-erosion': [{ reach_id: 45252100011, river: 'NODATA', width_m: 9821.4, erosion_m_per_yr: 31.27, accretion_m_per_yr: 24.1, source: 'REAL, Langhorst & Pavelsky 2022, CC BY 4.0' }, {}],
  'erosion-probability': [{ class: 'high', prob_low: 0.4, prob_high: 0.6, reach: 'Jamuna · Sariakandi', reach_bn: 'যমুনা · সারিয়াকান্দি', forecast_year: 2027, based_on_years: '2023-2026' }, {}],
  'bank-risk': [{ reach: 'Jamuna · Sariakandi', reach_bn: 'যমুনা · সারিয়াকান্দি', river: 'jamuna', bank: 'west', kind: 'bank', level: 'very_high', p_retreat_gt50m_pct: 41.6, braided: true, stopped: true, recent_span_m: 38.2, osm_protection_m: 120, max_3yr_retreat_m: 212, unet_strip_probability: 0.413, last_year: 2026, buildings_in_band: 1200, residents_in_band: 5160, schools_in_band: 1, mean_yearly_move_m: 63.4, risk_reasons: [{ key: 'unet', logit: 1.2 }, { key: 'mean_move', logit: 0.6 }] }, {}],
  'canal-fill-risk': [{ risk_class: 'high', mean_loss_prob_pct: 36.4, mean_fill_prob_pct: 24.1, mean_choke_prob_pct: 12.3, dominant_threat: 'earth_or_built_fill', area_m2: 1833.4, model_active: 'canal_fill_gbdt_v3' }, {}],
  'pond-loss': [{ tier: 'strong', score_pct: 88, area_m2: 14200, before: '2024-11-30', after: '2025-12-01', cause_tag: 'likely_fill', recheck_status: 'still_dry', recheck_season: 2026 }, { collection: { meta: { tiers: { strong: { checked: 30, right: 21 } } } } }],
  'cegis-hotspots': [{ label: 'CEGIS hotspot 4', source: 'Freihardt & Frey 2023, CC BY 4.0' }, {}],
  'cegis-2026': [{ upazila: 'Kazipur', upazila_bn: 'কাজিপুর', district: 'Sirajganj', district_bn: 'সিরাজগঞ্জ', river: 'Jamuna', river_bn: 'যমুনা', hydrolens_strips: 54, hydrolens_high_or_very_high: 12, source_url: 'https://bdnews24.com/x' }, {}],
  'admin-boundaries': [{ shapeName: 'Gabtali', shapeISO: '', canalwatch_boundary_level: 'ADM3' }, { nameBn: 'গাবতলী', collection: { boundary_year_represented: '2020' } }],
  microzones: [{ zone_code: 'C-04', label: 'চর ঘাগুয়া', landmark: 'স্কুলের পাশে', source_name: 'BWDB', source_url: null, source_license: 'CC BY 4.0', source_date: '2025-03-01', boundary_status: 'operator_supplied_unverified' }, {}],
  places: [{ id: 'kazipur', label: 'কাজিপুর', label_en: 'Kazipur', label_bn: 'কাজিপুর', upazila: 'Kazipur', upazila_bn: 'কাজিপুর', district: 'Sirajganj', district_bn: 'সিরাজগঞ্জ', module: 'charlife', caution: 'Weak here.', caution_bn: 'এখানে ফল দুর্বল।' }, {}],
  'field-reports': [{ id: 'r/1', category: 'bank_erosion', note: 'পাড়ে ফাটল', status: 'field_verified', photo_path: 'x.jpg', observed_at: '2026-12-01T20:00:00Z', created_at: '2026-12-03T04:00:00Z', accuracy_m: 12 }, {}],
  'scan-box': [{ lat: 24.75, lon: 89.76, radius_km: 2.5, upazila: 'Kazipur', upazila_bn: 'কাজিপুর', suggested_label: 'Jamuna · Kazipur', suggested_label_bn: 'যমুনা · কাজিপুর', waterways: [{ name: 'Jamuna', name_bn: 'যমুনা' }], exposure: { available: true, buildings: 1200, estimated_residents: 5160 } }, {}],
};
const KINDS = Object.keys(TYPICAL);

const inLanguage = (lang, run) => {
  setUiLang(lang);
  try {
    return run();
  } finally {
    setUiLang('en');
  }
};
const visible = (card) => [card.title, card.text, ...card.facts.flat(), card.caution, card.source, card.link?.label, card.photo?.alt].filter((part) => part !== undefined);
const fact = (card, label) => card.facts.find(([name]) => name === label)?.[1];

// Names, codes and licences that stay in Latin letters in Bangla text
const NAMES = /HydroLens|OpenStreetMap|OSM|Sentinel-\d|Landsat|CEGIS|BWDB|U-Net|REAL|Langhorst|Pavelsky|Freihardt|Frey|ODbL|CC BY(?: IGO)?|IGO|BBS|OCHA|geoBoundaries|hotspot|C-04|canal_fill_gbdt_v3/g;
const withoutNames = (text) => text.replace(NAMES, '');

// ---------------------------------------------------------------- layer list

test('every layer is described in both languages, once', () => {
  const en = inLanguage('en', () => layerCatalog());
  const bn = inLanguage('bn', () => layerCatalog());
  assert.equal(new Set(en.map((l) => l.key)).size, en.length);
  assert.deepEqual(en.map((l) => l.key), bn.map((l) => l.key));
  assert.equal(new Set(en.map((l) => l.name)).size, en.length, 'two layers have the same name');
  for (const [i, layer] of en.entries()) {
    const other = bn[i];
    assert.ok(layer.modules.length, layer.key);
    assert.equal(layer.legend.length, other.legend.length);
    assert.equal(Boolean(layer.limits), Boolean(other.limits), layer.key);
    const parts = (l) => [l.name, l.about, l.limits, l.source, ...l.legend.map((r) => r.label), ...l.now].filter((t) => t !== undefined);
    for (const text of parts(layer)) assert.doesNotMatch(text, /[\u0980-\u09ff]/, `${layer.key}: ${text}`);
    for (const text of [other.name, other.about]) assert.match(text, /[\u0980-\u09ff]/, layer.key);
    for (const text of parts(other)) if (text !== other.source) assert.doesNotMatch(withoutNames(text), /[A-Za-z]/, `${layer.key}: ${text}`);
  }
});

test('river layers belong to CharLife, canal and pond layers to CanalWatch', () => {
  const shownIn = (module) => layerCatalog().filter((l) => l.modules.includes(module)).map((l) => l.key);
  for (const key of ['bank-risk', 'erosion-probability', 'real-erosion', 'cegis-2026', 'cegis-hotspots']) {
    assert.ok(shownIn('charlife').includes(key) && !shownIn('canalwatch').includes(key), key);
  }
  for (const key of ['pond-loss', 'canal-fill-risk']) assert.ok(shownIn('canalwatch').includes(key) && !shownIn('charlife').includes(key), key);
  for (const key of ['water-loss', 'new-water', 'field-reports']) assert.ok(shownIn('charlife').includes(key) && shownIn('canalwatch').includes(key), key);
});

test('forecasts never use the red or blue of a seen change, and colour is never the only difference', () => {
  const change = [MAP_COLOURS.loss, MAP_COLOURS.gain];
  for (const colour of LEVEL_COLOURS) assert.ok(!change.includes(colour));
  for (const layer of layerCatalog()) {
    if (layer.group === 'risk') for (const row of layer.legend) assert.ok(!change.includes(row.colour), layer.key);
    const looks = layer.legend.map((row) => `${row.colour} ${row.mark}`);
    assert.equal(new Set(looks).size, looks.length, `${layer.key}: two legend rows look the same`);
  }
  const marks = ['bank-risk', 'erosion-probability', 'real-erosion', 'cegis-2026', 'cegis-hotspots'].map((key) => markOf(key, { level: 'high', class: 'high', erosion_m_per_yr: 20 }).mark);
  assert.equal(new Set(marks).size, marks.length, 'two river forecasts share a mark');
  assert.notEqual(markOf('water-loss').mark, markOf('new-water').mark);
  assert.equal(checkLegend().length, 2);
});

test('the class limits of the marks are those of the server', () => {
  const step = (rate) => markOf('real-erosion', { erosion_m_per_yr: rate }).step;
  assert.deepEqual([0, 4.9, 5, 14.9, 15, '29.9', 30].map(step), [0, 0, 1, 1, 2, 2, 3]);
  assert.equal(step(null), undefined);
  assert.equal(markOf('bank-risk', { level: 'unknown' }).colour, MAP_COLOURS.noLevel);
  assert.equal(markOf('bank-risk', { level: 'high', kind: 'char' }).mark, 'broken-line');
  assert.equal(markOf('pond-loss', { tier: 'strong', recheck_status: 'water_back' }).mark, 'dashed');
});

// ---------------------------------------------------------------- cards

test('every kind has a card and a hover line in both languages', () => {
  for (const kind of KINDS) {
    const [properties, context] = TYPICAL[kind];
    const [en, bn] = ['en', 'bn'].map((lang) => inLanguage(lang, () => ({ card: cardFor(kind, properties, context), hover: hoverText(kind, properties, context) })));
    assert.equal(en.card.facts.length, bn.card.facts.length, kind);
    assert.ok(en.hover && !en.hover.includes('\n') && en.hover.length < 110, `${kind}: ${en.hover}`);
    if (!['microzones', 'field-reports'].includes(kind)) {
      for (const text of [...visible(en.card), en.hover]) assert.doesNotMatch(text, /[\u0980-\u09ff]/, `${kind}: ${text}`);
    }
    for (const text of [...visible(bn.card).filter((t) => t !== bn.card.source), bn.hover]) {
      assert.doesNotMatch(withoutNames(text), /[A-Za-z]/, `${kind}: ${text}`);
    }
    for (const { card } of [en, bn]) for (const text of visible(card)) assert.doesNotMatch(text, /[<>]|undefined|null|NaN|NODATA|\s{2}/, `${kind}: ${text}`);
  }
  assert.equal(cardFor('aoi', {}), null);
  assert.equal(hoverText('aoi', {}), '');
});

test('satellite, AI and forecast cards always say how far they can be trusted', () => {
  for (const kind of KINDS) if (kind !== 'field-reports') assert.ok(cardFor(kind, {}).caution, kind);
});

test('missing and odd values are left out, never shown', () => {
  const odd = [undefined, null, {}];
  for (const value of [null, undefined, '', 'NODATA', 'abc', NaN, {}, [], Infinity, false]) {
    odd.push(...KINDS.map((kind) => Object.fromEntries(Object.keys(TYPICAL[kind][0]).map((key) => [key, value]))));
  }
  for (const lang of ['en', 'bn']) {
    inLanguage(lang, () => {
      for (const kind of KINDS) {
        for (const properties of odd) {
          const card = cardFor(kind, properties, {});
          assert.ok(card.title, kind);
          for (const text of [...visible(card), hoverText(kind, properties, {})]) {
            assert.doesNotMatch(text, /undefined|null|NaN|NODATA|Infinity|\[object|—/, `${kind}: ${text}`);
          }
          for (const [label, shown] of card.facts) assert.ok(label && shown, kind);
        }
      }
    });
  }
  const empty = cardFor('bank-risk', { risk_reasons: [], p_retreat_gt50m_pct: null });
  assert.deepEqual(empty.facts, []);
});

test('numbers sent as text are read as numbers', () => {
  const card = cardFor('real-erosion', { river: 'Padma', erosion_m_per_yr: '12.34', width_m: '4200.4' });
  assert.equal(fact(card, 'Bank lost'), '12.3 m a year');
  assert.equal(fact(card, 'River width'), '4,200 m');
  assert.equal(fact(card, 'New land'), undefined);
});

test('a marked change offers the pictures, its history and zoom', () => {
  const [properties, context] = TYPICAL['water-loss'];
  const card = cardFor('water-loss', properties, context);
  assert.deepEqual(card.actions, [{ do: 'compare' }, { do: 'history', analysisId: 'a1', index: 7 }, { do: 'zoom' }]);
  assert.equal(card.tone, 'loss');
  assert.match(card.text, /picture of 10 Jan 2026 this was water.*20 Nov 2026 it is land/);
  assert.equal(fact(card, 'Area'), '1.42 ha');
  assert.equal(inLanguage('bn', () => cardFor('water-loss', properties, context)).facts[0][1], '১.৪২ হেক্টর');

  const history = (kind, p, c) => cardFor(kind, p, c).actions.some((a) => a.do === 'history');
  assert.ok(!history('new-water', ...TYPICAL['new-water']), 'only water that became land has a history');
  assert.ok(!history('detail', ...TYPICAL.detail));
  assert.ok(!history('water-loss', { ...properties, _cw_idx: undefined }, context));
  assert.ok(history('water-loss', { ...properties, _cw_idx: undefined }, { ...context, index: 0 }), 'the first shape has number 0');
  assert.deepEqual(cardFor('water-loss', properties, {}).actions, [{ do: 'zoom' }]);
});

test('a check from the short list only knows the date of its later picture', () => {
  const text = cardFor('water-loss', TYPICAL['water-loss'][0], { check: { id: 'a1', after_datetime: '2026-11-20T04:30:00Z' } }).text;
  assert.match(text, /earlier picture this was water, in the one of 20 Nov 2026/);
});

test('tiny spots are given in square metres, with a warning about their shape', () => {
  const card = cardFor('new-water', ...TYPICAL['new-water']);
  assert.equal(fact(card, 'Area'), '217 m²');
  assert.match(card.caution, /only a few dots/);
  assert.doesNotMatch(cardFor('water-loss', ...TYPICAL['water-loss']).caution, /dots/);
  assert.equal(spotArea({ area_hectares: 12.34 }), '12.3 ha');
  assert.equal(spotArea({ area_m2: 14000 }), '1.40 ha');
  assert.equal(spotArea({}), '');
});

test('no card claims that something was filled or built illegally', () => {
  for (const kind of KINDS) for (const text of visible(cardFor(kind, ...TYPICAL[kind]))) assert.doesNotMatch(text, /illegal|confirmed (erosion|filling)|suspected/i, text);
});

test('a bank says why it is marked, in plain text', () => {
  const [bank] = TYPICAL['bank-risk'];
  assert.deepEqual(bankRiskReasons(bank), [
    'The AI model gives the land behind this bank a higher chance than usual of becoming river (41%).',
    'This bank moves a lot, about 63 m a year on average.',
  ]);
  assert.equal(bankRiskReasons({ risk_reasons: [{ key: 'unet' }], p_retreat_gt50m_pct: null }), null);
  assert.equal(bankRiskReasons({ p_retreat_gt50m_pct: 12 }), null);
  assert.deepEqual(bankRiskReasons({ risk_reasons: [{ key: 'new_reason' }, null], p_retreat_gt50m_pct: 12 }), []);
  assert.match(fact(cardFor('bank-risk', { ...bank, risk_reasons: [] }), 'Why it is marked'), /No single reason/);

  const card = cardFor('bank-risk', bank);
  assert.equal(fact(card, 'On the strip behind this bank'), '1,200 buildings, about 5,160 people, 1 school');
  assert.match(card.text, /41\.6%.*within 38 m for 4 years/);
  assert.match(card.caution, /0\.82/);
  assert.match(cardFor('bank-risk', { ...bank, river: 'teesta' }).caution, /weak.*0\.70/);
  assert.match(cardFor('bank-risk', bank, { collection: { metadata: { skill: { held_out_auc: 0.85 } } } }).caution, /0\.85/);
});

test('homes behind a bank are left out when the layer was built without a map of buildings', () => {
  const none = { ...TYPICAL['bank-risk'][0], buildings_in_band: 0, residents_in_band: 0, schools_in_band: 0 };
  const some = { ...none, buildings_in_band: 3 };
  const said = (...list) => fact(cardFor('bank-risk', none, { collection: { features: list.map((properties) => ({ properties })) } }), 'On the strip behind this bank');
  assert.equal(said(none, none), undefined);
  assert.equal(said(none, some), '0 buildings, about 0 people, 0 schools');
});

test('the AI card is silent about a certainty that was read beside the shape', () => {
  const sure = (probability) => fact(cardFor('ml-prob', { predicted_class: 'vegetation_blockage', probability }), 'How sure the model is');
  assert.equal(sure(0.781), '78%');
  assert.equal(sure(0), undefined);
});

test('the card of a forecast shows the mark of its own level', () => {
  assert.deepEqual(cardFor('erosion-probability', { class: 'very high' }).mark, markOf('erosion-probability', { class: 'very high' }));
  assert.equal(cardFor('bank-risk', { level: 'high', kind: 'char' }).mark.mark, 'broken-line');
  assert.equal(cardFor('water-loss', {}).mark, undefined);
});

test('a pond gives the share of places like it that were right', () => {
  const [pond, context] = TYPICAL['pond-loss'];
  assert.match(cardFor('pond-loss', pond, context).caution, /about 7 were really filled/);
  assert.match(cardFor('pond-loss', pond).caution, /about 4 to 5 were/);
  const back = { ...pond, recheck_status: 'water_back' };
  assert.match(fact(cardFor('pond-loss', back, context), 'Looked at again'), /filling is less likely/);
  assert.match(hoverText('pond-loss', back), /water seen again in 2026/);
});

test('the open-ended class of a forecast is "or more"', () => {
  const chance = (low, high) => fact(cardFor('erosion-probability', { prob_low: low, prob_high: high }), 'Chance');
  assert.equal(chance(0.4, 0.6), '40 to 60%');
  assert.equal(chance(0.6, 1), '60% or more');
  assert.equal(chance(null, null), undefined);
});

test('a report shows its note and photo only when the server sends them', () => {
  const [report] = TYPICAL['field-reports'];
  const card = cardFor('field-reports', report);
  assert.equal(card.text, 'পাড়ে ফাটল');
  assert.equal(card.photo.url, '/api/v1/observations/r%2F1/photo');
  assert.equal(fact(card, 'Seen on'), '2 Dec 2026', 'dates are in Bangladesh time');
  assert.equal(fact(card, 'Sent by'), undefined);
  const waiting = cardFor('field-reports', { ...report, status: 'pending_review', note: null, photo_path: null });
  assert.equal(waiting.photo, undefined);
  assert.match(waiting.text, /after an official has checked/);
  assert.match(waiting.caution, /not been confirmed/);
});

test('uncounted buildings are not shown as zero', () => {
  const [target] = TYPICAL['scan-box'];
  const labels = (t) => cardFor('scan-box', t).facts.map(([label]) => label);
  assert.ok(labels(target).includes('Buildings on OpenStreetMap'));
  assert.ok(!labels({ ...target, exposure: { available: false, buildings: 0, estimated_residents: 0 } }).includes('Buildings on OpenStreetMap'));
});

test('only web addresses become links', () => {
  assert.equal(cardFor('cegis-2026', { source_url: 'javascript:alert(1)' }).link, undefined);
  assert.equal(cardFor('microzones', { source_url: 'data:text/html,x' }).link, undefined);
  assert.equal(cardFor('osm-wetlands', ...TYPICAL['osm-wetlands']).link.href, 'https://www.openstreetmap.org/way/1072043422');
});

test('a watched place opens itself', () => {
  assert.deepEqual(cardFor('places', ...TYPICAL.places).actions, [{ do: 'open-place', regionId: 'kazipur' }]);
  assert.equal(cardFor('places', ...TYPICAL.places).title, 'Kazipur');
});

test('a union border says its own year, not that of the upazilas', () => {
  const collection = { boundary_year_represented: '2020', sources: { ADM3: { boundary_year_represented: '2020' }, ADM4: { boundary_year_represented: '2015' } } };
  const year = (level) => fact(cardFor('admin-boundaries', { shapeName: 'Kazla', canalwatch_boundary_level: level }, { collection }), 'Border as it was in');
  assert.equal(year('ADM4'), '2015');
  assert.equal(year('ADM3'), '2020');
});
