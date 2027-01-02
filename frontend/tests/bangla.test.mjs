import test from 'node:test';
import assert from 'node:assert/strict';
import { localise, localiseProps, setUiLang, toBangla } from '../src/i18n/localise.ts';
import { BN, BN_ONLY } from '../src/i18n/bangla.ts';

test('English mode changes nothing', () => {
  setUiLang('en');
  const props = { children: 'Open Case', title: 'Close' };
  assert.equal(localiseProps('button', props), props);
  assert.equal(localise('Open Case'), 'Open Case');
});

test('Bangla mode translates text, labels, digits and units', () => {
  setUiLang('bn');
  assert.deepEqual(localiseProps('button', { children: ['Open Case', 12], title: 'Close' }), { children: ['কেস খুলুন', '১২'], title: 'বন্ধ করুন' });
  assert.equal(toBangla('979.3 ha'), '৯৭৯.৩ হেক্টর');
  assert.equal(toBangla(' km · '), ' কিমি · ');
  assert.equal(toBangla('1.5 ha/yr'), '১.৫ হেক্টর/বছর');
  assert.doesNotMatch(toBangla('net same-season water-area trend over 12 scenes'), /[A-Za-z0-9]/);
  assert.equal(toBangla('Check 2 of 9'), 'মোট ৯টির মধ্যে ২ নম্বর');
  assert.equal(localiseProps(Symbol.for('react.fragment'), { children: '31টি' }).children, '৩১টি');
});

test('codes, names, commands and form values are left alone', () => {
  setUiLang('bn');
  assert.equal(toBangla('ResSE-ASPP U-Net v4 (2021 Multi-Basin GPU)'), 'ResSE-ASPP U-Net v4 (2021 Multi-Basin GPU)');
  assert.equal(toBangla('CC BY 4.0'), 'CC BY 4.0');
  assert.equal(toBangla('যেমন C-04'), 'যেমন C-04');
  assert.equal(localiseProps('code', { children: 'run 5' }).children, 'run 5');
  assert.equal(localiseProps('option', { value: 'BWDB', children: 'BWDB' }).value, 'BWDB');
  const custom = () => null;
  assert.equal(localiseProps(custom, { children: 'Close' }).children, 'Close');
});

test('every dictionary entry gives Bangla and keeps its placeholders', () => {
  for (const [en, bn] of Object.entries(BN)) {
    if (!bn) continue;
    assert.match(bn, /[\u0980-\u09ff]/, en);
    for (const slot of bn.match(/\{\d\}/g) || []) assert.ok(en.includes(slot), `${en}: ${slot}`);
  }
  for (const pair of BN_ONLY) {
    const out = toBangla(pair);
    assert.match(out, /[\u0980-\u09ff]/, pair);
    assert.doesNotMatch(out, /[A-Za-z]/, pair);
  }
});

test('scan progress from the server is shown in Bangla', () => {
  setUiLang('bn');
  // the messages in canalwatchai/controllers/intelligence_controller.py and main.py
  for (const m of ['Waiting to start', 'Downloading satellite pictures…', 'AI is checking land and water…', 'Counting homes, schools and embankments nearby…']) {
    assert.doesNotMatch(toBangla(`12% · ${m}`), /[A-Za-z]/, m);
  }
  assert.equal(toBangla('Comparing photo + radar…'), 'সাধারণ ছবি ও রাডার তুলনা করা হচ্ছে…');
});
