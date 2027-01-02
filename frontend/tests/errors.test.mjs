import test from 'node:test';
import assert from 'node:assert/strict';
import { setUiLang } from '../src/i18n/localise.ts';
import { errorText } from '../src/utils/errors.ts';

test('server messages are shown in the page language', () => {
  setUiLang('en');
  assert.equal(errorText('Analysis not found.', 404), 'Analysis not found.');
  setUiLang('bn');
  assert.equal(errorText('Analysis not found.', 404), 'এই তুলনাটি পাওয়া যায়নি।');
  assert.match(errorText('ValueError: Choose no more than 31 days per import.'), /৩১ দিন/);
  for (const status of [404, 413, 422, 502, undefined]) assert.doesNotMatch(errorText('Brand new message.', status), /[A-Za-z]/);
  setUiLang('en');
});
