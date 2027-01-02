import { readFileSync } from 'node:fs';
import type { Download, Page } from '@playwright/test';
import { expect, logIn, open, ROLES, stage, test } from '../fixtures';

// a real 320 x 240 JPEG, drawn by the browser
const photo = async (page: Page) =>
  Buffer.from(
    await page.evaluate(() => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 240 });
      const pen = canvas.getContext('2d')!;
      pen.fillStyle = '#4a7c59';
      pen.fillRect(0, 0, 320, 240);
      pen.fillStyle = '#2d6f8e';
      pen.fillRect(0, 130, 320, 110);
      return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
    }),
    'base64',
  );

async function startReport(page: Page, kind = 'The bank is breaking') {
  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Report' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: /Say what happened/ }).click();
  await sheet.locator('label').filter({ has: page.getByRole('radio', { name: kind }) }).click();
  return sheet;
}
const sendIt = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Send report' }).click();
const posted = (page: Page) => {
  const list: string[] = [];
  page.on('request', (r) => r.method() === 'POST' && /\/api\/v1\/observations(\?|$)/.test(r.url()) && list.push(r.postData() ?? ''));
  return list;
};

/** The app keeps itself for later a few seconds after it has opened. */
const copyIsMade = (page: Page) =>
  expect
    .poll(
      () => page.evaluate(async () => Boolean(navigator.serviceWorker.controller) && (await caches.keys()).some((name) => name.startsWith('hydrolens-page-')) && Boolean(await caches.match('/api/v1/regions'))),
      { timeout: 30_000 },
    )
    .toBe(true);

test.describe('a field report', () => {
  test('with photo and coordinates reaches the server, gets a code, and the code can be looked up', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    const sheet = await startReport(page);
    await sheet.getByLabel(/One line about it/).fill('২০ মিটার পাড় ভেঙেছে');
    await sheet.getByLabel(/Your name/).fill('Rahima');
    await sheet.getByRole('button', { name: /Add a photo/ }).click();
    await sheet.getByLabel('Choose a photo').setInputFiles({ name: 'bank.jpg', mimeType: 'image/jpeg', buffer: await photo(page) });
    await expect(sheet.getByText('Ready to send')).toBeVisible();
    await sheet.getByRole('button', { name: /Mark the place/ }).click();
    await sheet.getByRole('button', { name: 'Type the coordinates' }).click();
    await sheet.getByLabel('Latitude').fill('24.86');
    await sheet.getByLabel('Longitude').fill('89.6');
    const answer = page.waitForResponse((r) => /\/api\/v1\/observations(\?|$)/.test(r.url()) && r.request().method() === 'POST');
    await sendIt(page);
    const saved = await (await answer).json();
    await expect(page.getByRole('dialog', { name: 'Sent. Thank you' })).toBeVisible();
    const code = saved.id.slice(0, 8).toUpperCase();
    await expect(page.getByRole('dialog')).toContainText(new RegExp(code, 'i'));

    // the public sees the kind, the spot and the date, never the note, the name or the photo
    const open_ = await (await page.request.get('/api/v1/observations?region_id=sariakandi')).text();
    expect(open_).toContain(saved.id);
    expect(open_).not.toContain('Rahima');
    expect(open_).not.toContain('ভেঙেছে');

    await page.getByRole('button', { name: 'See reports of this place' }).click();
    await page.getByLabel('Report code').fill(code);
    await page.getByRole('button', { name: 'Look', exact: true }).click();
    await expect(stage(page, 'community').getByText(/received|arrived|waiting|not yet checked/i).first()).toBeVisible();
  });

  test('needs a kind, and says so instead of sending', async ({ page }) => {
    const sent = posted(page);
    await open(page, 'map', 'sariakandi');
    await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Report' }).click();
    await sendIt(page);
    await expect(page.getByText('Choose one of these first.')).toBeVisible();
    expect(sent).toHaveLength(0);
  });

  test('a file that is no picture is refused with a reason', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    const sheet = await startReport(page);
    await sheet.getByRole('button', { name: /Add a photo/ }).click();
    await sheet.getByLabel('Choose a photo').setInputFiles({ name: 'note.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('this is text') });
    await expect(sheet.getByRole('alert').first()).toBeVisible();
    await expect(sheet.getByText('Ready to send')).toHaveCount(0);
  });

  test('a position that is refused leaves the other ways open', async ({ page, context }) => {
    await context.clearPermissions();
    await open(page, 'map', 'sariakandi');
    const sheet = await startReport(page);
    await sheet.getByRole('button', { name: /Mark the place/ }).click();
    await sheet.getByRole('button', { name: 'I am standing here' }).click();
    await expect(sheet.getByRole('alert').first()).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Type the coordinates' })).toBeEnabled();
  });

  test('the position of the phone is taken when it is allowed', async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 24.861, longitude: 89.602, accuracy: 12 });
    const sent = posted(page);
    await open(page, 'map', 'sariakandi');
    const sheet = await startReport(page, 'Water looks normal');
    await sheet.getByRole('button', { name: /Mark the place/ }).click();
    await sheet.getByRole('button', { name: 'I am standing here' }).click();
    await expect(sheet.getByText(/24\.861/).first()).toBeVisible();
    await sendIt(page);
    await expect(page.getByRole('dialog', { name: 'Sent. Thank you' })).toBeVisible();
    expect(JSON.parse(sent[0])).toMatchObject({ accuracy_m: 12, geometry: { type: 'Point', coordinates: [89.602, 24.861] } });
  });

  test('what was typed is still there after a reload', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    const sheet = await startReport(page);
    await sheet.getByLabel(/One line about it/).fill('half a sentence');
    await page.reload();
    await expect(stage(page, 'map')).toHaveClass(/is-on/);
    await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Report' }).click();
    const say = page.getByRole('button', { name: /Say what happened/ });
    if ((await say.getAttribute('aria-expanded')) !== 'true') await say.click();
    await expect(page.getByLabel(/One line about it/)).toHaveValue('half a sentence');
  });

  test('a second tab that closes its own report does not delete the one begun here', async ({ page, context }) => {
    const other = await context.newPage();
    await open(other, 'map', 'sariakandi');
    await startReport(other, 'Water looks normal');
    await sendIt(other);
    await expect(other.getByRole('dialog', { name: 'Sent. Thank you' })).toBeVisible();
    await open(page, 'map', 'sariakandi');
    const sheet = await startReport(page);
    await sheet.getByLabel(/One line about it/).fill('begun in the first tab');
    await other.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await page.waitForTimeout(500);
    await expect(sheet.getByLabel(/One line about it/)).toHaveValue('begun in the first tab');
    expect(await page.evaluate(() => localStorage.getItem('hydrolens_report_draft'))).toContain('begun in the first tab');
  });

  test('without a connection it waits on the device, survives a reload, and goes out once when the connection is back', async ({ page, context, trouble }) => {
    trouble.expected.push(/ERR_INTERNET_DISCONNECTED|ERR_FAILED/);
    const sent = posted(page);
    await open(page, 'community', 'kazipur');
    await copyIsMade(page);
    await context.setOffline(true);
    const sheet = await startReport(page, 'Weeds block the water');
    await sheet.getByLabel(/One line about it/).fill('kept while offline');
    await sendIt(page);
    await expect(page.getByRole('dialog', { name: 'Kept on this device' })).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText('has not been sent yet');
    await page.reload();
    await expect(stage(page, 'community').getByText('Waiting to be sent: 1')).toBeVisible({ timeout: 20_000 });
    sent.length = 0;
    await context.setOffline(false);
    await expect(stage(page, 'community').getByText('Waiting to be sent: 1')).toHaveCount(0, { timeout: 40_000 });
    const list = await (await page.request.get('/api/v1/observations?region_id=kazipur')).json();
    expect((list.observations ?? list).length).toBe(1);
  });
});

test.describe('the official desk', () => {
  test('a wrong password is refused in plain words and nothing of the desk is shown', async ({ page, trouble }) => {
    trouble.expected.push(/401/);
    await open(page, 'ops');
    await page.getByLabel('Login name').fill(ROLES.admin);
    await page.getByLabel('Password', { exact: true }).fill('not-the-password');
    await stage(page, 'ops').getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(stage(page, 'ops').getByRole('alert')).toContainText(/password|login/i);
    await expect(page.getByRole('tab')).toHaveCount(0);
  });

  test('the server itself refuses what a role may not do', async ({ page }) => {
    for (const path of ['/api/v1/ops/cases', '/api/v1/auth/accounts', '/api/v1/ops/audit-logs']) expect([401, 403]).toContain((await page.request.get(path)).status());
    await logIn(page, 'inspector');
    await expect(page.getByRole('tab', { name: 'Accounts' })).toHaveCount(0);
    expect((await page.request.get('/api/v1/auth/accounts')).status()).toBe(403);
  });

  test('a case goes from a marked spot to closed, and every step is in its file', async ({ page }) => {
    await logIn(page, 'reviewer');
    await page.getByRole('button', { name: 'Open a new case' }).click();
    const form = page.getByRole('region', { name: 'New case' });
    await form.locator('label').filter({ has: page.getByRole('radio', { name: /Water became land 553/ }) }).click();
    await form.getByLabel('Case title').fill('Sand where the channel was');
    await form.getByRole('button', { name: 'Open the case' }).click();
    const desk = stage(page, 'ops');
    await expect(desk.getByText('Sand where the channel was').first()).toBeVisible();
    await desk.getByLabel('Officer in charge').fill('Karim');
    await desk.getByRole('button', { name: 'Assign to officer' }).click();
    for (const [note, action] of [['Went there, new char', 'Mark as field checked'], ['Natural sandbar', 'Close as resolved']]) {
      await expect(desk.getByRole('button', { name: action })).toBeDisabled();
      await desk.getByLabel('What was seen or decided').fill(note);
      await desk.getByRole('button', { name: action }).click();
      await expect(desk.getByText(note).first()).toBeVisible();
    }
    await expect(desk.getByRole('button', { name: 'Open again' })).toBeVisible();
    const cases = await (await page.request.get('/api/v1/ops/cases')).json();
    const mine = (cases.cases ?? cases).find((c: any) => c.title === 'Sand where the channel was');
    expect(mine.status).toBe('resolved');
    await page.getByRole('tab', { name: 'Log' }).click();
    await expect(page.getByRole('tabpanel')).toContainText('Sand where the channel was');
  });

  test('a round of field visits keeps the day that was chosen', async ({ page }) => {
    await logIn(page, 'inspector');
    const areas = await (await page.request.get('/api/v1/areas/5.1.1.1')).json();
    const [first, second] = areas.visits.bank.map((spot: any) => spot.code);
    await page.getByRole('tab', { name: 'Field visits' }).click();
    const desk = stage(page, 'ops');
    const find = async (code: string) => {
      await desk.getByLabel('Code from the sheet').fill(code);
      await desk.getByRole('button', { name: 'Find the spot' }).click();
      await expect(desk.locator('input[type=date]')).toBeVisible();
    };
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await find(first);
    await desk.locator('input[type=date]').fill(day);
    await desk.locator('label').filter({ has: page.getByRole('radio') }).first().click();
    const sent = page.waitForRequest((r) => r.method() === 'POST' && /field-checks/.test(r.url()));
    await desk.locator('form').filter({ has: page.locator('input[type=date]') }).locator('button[type=submit]').click();
    expect((await sent).postDataJSON().checked_on).toBe(day);
    await expect(desk.locator('input[type=date]')).toHaveCount(0);
    await find(second);
    await expect(desk.locator('input[type=date]')).toHaveValue(day);
  });

  test('two people at one case: the later save does not overwrite the earlier one', async ({ page, browser }) => {
    await logIn(page, 'reviewer');
    await page.getByRole('button', { name: 'Open a new case' }).click();
    const form = page.getByRole('region', { name: 'New case' });
    await form.getByRole('button', { name: 'Other' }).click();
    await form.getByLabel('Case title').fill('Two at once');
    await form.getByRole('button', { name: 'Open the case' }).click();
    const desk = stage(page, 'ops');
    await desk.getByLabel('Officer in charge').fill('From the first window');
    const cases = await (await page.request.get('/api/v1/ops/cases')).json();
    const { id } = (cases.cases ?? cases).find((c: any) => c.title === 'Two at once');
    const other = await browser.newPage();
    await logIn(other, 'admin');
    const change = await other.evaluate(async (caseId) => (await fetch(`/api/v1/ops/cases/${caseId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note: 'from a colleague' }) })).status, id);
    expect(change).toBe(200);
    await other.close();
    await desk.getByRole('button', { name: 'Assign to officer' }).click();
    await expect(desk.getByText(/A colleague changed this case in the meantime/)).toBeVisible();
    await expect(desk.getByLabel('Officer in charge')).toHaveValue('From the first window');
    await expect(desk.getByText('from a colleague').first()).toBeVisible();
  });

  test('an admin gives an account; its owner must choose a password before the desk opens', async ({ page, browser }) => {
    await logIn(page, 'admin');
    await page.getByRole('tab', { name: 'Accounts' }).click();
    await page.getByRole('button', { name: /new account|add an account/i }).first().click();
    await page.getByLabel('Full name').fill('Nasima Test');
    await page.getByLabel('Login name').fill('nasima');
    const made = page.waitForResponse((r) => /\/auth\/accounts$/.test(r.url()) && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Add the account' }).click();
    const text = await (await made).text();
    const temporary = JSON.parse(text).temporary_password;
    expect(temporary, text).toBeTruthy();
    const own = await browser.newPage();
    await open(own, 'ops');
    await own.getByLabel('Login name').fill('nasima');
    await own.getByLabel('Password', { exact: true }).fill(temporary);
    await own.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(own.getByRole('heading', { name: /Choose your own password/ })).toBeVisible();
    await expect(own.getByRole('tab')).toHaveCount(0);
    await own.getByLabel(/temporary password/).fill(temporary);
    await own.getByLabel('New password', { exact: true }).fill('river-stone-lamp-42');
    await own.getByLabel('New password again').fill('river-stone-lamp-43');
    await own.getByRole('button', { name: 'Save password' }).click();
    await expect(own.getByText('The two new passwords are different.')).toBeVisible();
    await own.getByLabel('New password again').fill('river-stone-lamp-42');
    await own.getByRole('button', { name: 'Save password' }).click();
    await expect(own.getByRole('tab', { name: 'Cases' })).toBeVisible();
    await own.getByRole('button', { name: 'Log out' }).click();
    await expect(own.getByLabel('Login name')).toBeVisible();
    expect((await own.request.get('/api/v1/ops/cases')).status()).toBe(401);
    await own.close();
  });
});

test.describe('satellite checks', () => {
  test('HydroLens chooses two pictures, compares them on the server, and the new check opens', async ({ page }) => {
    test.setTimeout(150_000);
    await open(page, 'review', 'kazipur');
    await page.getByText('Photos only', { exact: true }).click();
    await page.locator('label').filter({ has: page.getByRole('checkbox', { name: /Also ask the AI/ }) }).click();
    await page.getByRole('button', { name: 'Last 2 years' }).click(); // the drawn archive has one clear photo a year
    await page.getByRole('button', { name: 'Start the check' }).click();
    await expect(page.getByText(/^Checking Kazipur/)).toBeVisible();
    await expect(page.getByText(/The new check of Kazipur.* is ready/)).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText('It is now open at the top of this page.')).toBeVisible();
    const saved = await (await page.request.get('/api/v1/analyses?region_id=kazipur')).json();
    expect((saved.analyses ?? saved).length).toBeGreaterThan(0);
  });

  test('own pictures: too cloudy ones are left out and a pair can be compared', async ({ page }) => {
    await open(page, 'review', 'sariakandi');
    await page.getByRole('button', { name: 'Choose the pictures yourself' }).click();
    await page.getByRole('button', { name: 'Last 2 years' }).click();
    await page.getByRole('button', { name: 'Find pictures' }).click();
    await expect(page.getByText('2 pictures found.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Compare these two' })).toBeEnabled();
  });

  test('a period that ends before it starts cannot be searched', async ({ page }) => {
    await open(page, 'review', 'sariakandi');
    const part = page.locator('#review-new');
    await part.getByLabel('From', { exact: true }).fill('2026-12-01');
    await part.getByLabel('To', { exact: true }).fill('2026-01-01');
    await expect(part.getByRole('button', { name: 'Start the check' })).toBeDisabled();
  });
});

const bytesOf = async (file: Download) => readFileSync(await file.path());

test.describe('reports and files', () => {
  const FILES: Array<[name: string, ending: RegExp, check: (bytes: Buffer) => void]> = [
    ['Full report', /^hydrolens-sariakandi-.*\.pdf$/, (b) => expect(b.subarray(0, 5).toString()).toBe('%PDF-')],
    ['Marked areas (GeoJSON)', /\.geojson$/, (b) => expect(JSON.parse(b.toString()).features.length).toBe(6)],
    ['Satellite measurements (GeoTIFF)', /\.tif$/, (b) => expect(['II*\0', 'MM\0*']).toContain(b.subarray(0, 4).toString('latin1'))],
    ['Everything together', /\.zip$/, (b) => expect(b.subarray(0, 2).toString()).toBe('PK')],
    ['Riverbank check sheet', /\.pdf$/, (b) => expect(b.subarray(0, 5).toString()).toBe('%PDF-')],
    ['Excel list', /\.xlsx$/, (b) => expect(b.subarray(0, 2).toString()).toBe('PK')],
  ];
  test('each download is a whole file of its kind with a speaking name', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    await page.getByRole('button', { name: 'Reports', exact: true }).click();
    for (const [name, ending, check] of FILES) {
      const file = page.waitForEvent('download');
      await page.getByRole('button', { name: `Download: ${name}` }).click();
      const got = await file;
      expect(got.suggestedFilename()).toMatch(ending);
      check(await bytesOf(got));
    }
  });

  test('a place without a check offers to make one and prints no finding', async ({ page }) => {
    await open(page, 'map', 'arial_beel');
    await page.getByRole('button', { name: 'Reports', exact: true }).click();
    await expect(page.getByText('No satellite check here yet')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'More tools' }).click();
    await page.getByRole('button', { name: 'One-page summary to print' }).click();
    const sheet = page.getByRole('article');
    await expect(sheet.getByText('No satellite check is saved for this place yet.')).toBeVisible();
    await expect(sheet).not.toContainText('were compared. The marks show');
  });

  test('the one-page summary fits one sheet of A4', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    await page.getByRole('button', { name: 'More tools' }).click();
    await page.getByRole('button', { name: 'One-page summary to print' }).click();
    await expect(page.getByRole('button', { name: 'Print or save' })).toBeEnabled();
    const pdf = (await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page\b(?!s)/g)).toHaveLength(1);
  });

  test('open data is filtered by district and the file says so', async ({ page }) => {
    await open(page, 'area');
    await page.getByRole('button', { name: 'More tools' }).click();
    await page.getByRole('button', { name: 'Open data' }).click();
    const district = page.getByRole('dialog').getByLabel('District');
    await district.selectOption({ index: 1 });
    const file = page.waitForEvent('download');
    await page.getByRole('button', { name: /Download: Table/ }).first().click();
    const got = await file;
    expect(got.suggestedFilename()).toMatch(/^hydrolens-\w+-.+\.csv$/);
    expect((await bytesOf(got)).toString()).toContain(',');
  });
});

test.describe('the map', () => {
  test('every layer of the catalogue can be switched without an error, and says when it has nothing', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    await page.getByRole('button', { name: 'All layers' }).click();
    const panel = page.getByRole('complementary', { name: 'Show on the map' });
    await panel.getByRole('button', { name: 'Show all layers' }).click();
    const names = await panel.getByRole('switch').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label') || el.textContent || ''));
    expect(names.length).toBeGreaterThan(15);
    for (const one of await panel.getByRole('switch').all()) {
      const was = await one.getAttribute('aria-checked');
      await one.click();
      await expect(one).toHaveAttribute('aria-checked', was === 'true' ? 'false' : 'true');
      await one.click();
      await expect(one).toHaveAttribute('aria-checked', was!);
    }
    // all of them on: each row says whether its layer is there
    for (const one of await panel.getByRole('switch').all()) if ((await one.getAttribute('aria-checked')) === 'false') await one.click();
    await expect(panel.getByText('Loading…')).toHaveCount(0);
    const missing = (await panel.getByRole('listitem').filter({ hasText: 'Not available on this server.' }).getByRole('switch').allInnerTexts()).map((name) => name.trim());
    expect(missing.length).toBeGreaterThan(2);
    const here = names.map((name) => name.trim()).filter((name) => !missing.includes(name));
    for (const name of ['Water became land', 'Land became water']) expect(missing).not.toContain(name);
    expect(here.length).toBeGreaterThan(5);
    await expect(panel.getByText('Could not be loaded.')).toHaveCount(0);
  });

  test('search finds a place by its Bangla and its English name', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    const box = page.getByRole('combobox', { name: 'Search a place, river or canal' });
    for (const text of ['Testpur', 'টেস্টপুর']) {
      await box.fill(text);
      await expect(page.getByRole('option').first()).toBeVisible();
    }
    await box.fill('zzzzqq');
    await expect(page.getByText(/No place, river or canal found/)).toBeVisible();
  });

  test('a spot is looked up, checked on the server, and opens as a place of its own', async ({ page }) => {
    test.setTimeout(150_000);
    await open(page, 'map', 'sariakandi');
    await expect(stage(page, 'map').getByText('742.7').first()).toBeVisible();
    await page.getByRole('button', { name: 'Check any spot' }).click();
    await page.getByRole('button', { name: 'Use the middle of the map' }).click();
    const card = page.getByRole('region', { name: 'Check this spot' });
    await expect(card).toContainText('24.86'); // the outlines of the upazilas are an optional layer that this server does without
    // another place: the card belongs to the view before
    await card.getByRole('button', { name: 'Check this spot now' }).click();
    await expect(page.getByText(/Your satellite check is being made|Looking for clear/).first()).toBeVisible();
    await expect(page).toHaveURL(/#\/map\/(?!sariakandi)/, { timeout: 120_000 });
  });

  test('the card of a spot picked on the map of the whole country stays when a window is opened and closed', async ({ page }) => {
    await open(page, 'map');
    await page.getByRole('combobox', { name: 'Search a place, river or canal' }).fill('Testpur');
    await page.getByRole('option', { name: /Testpur/ }).first().click();
    await page.waitForTimeout(2500); // the map flies there
    await page.getByRole('button', { name: 'Check any spot' }).click();
    await page.getByRole('button', { name: 'Use the middle of the map' }).click();
    const card = page.getByRole('region', { name: 'Check this spot' });
    await expect(card).toBeVisible();
    await expect(page).toHaveURL(/#\/map$/);
    await page.getByRole('button', { name: 'Reports', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.waitForTimeout(600);
    await expect(card).toBeVisible();
    await expect(page).toHaveURL(/#\/map$/);
  });

  test('the card of a spot closes when another place is opened', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    await page.getByRole('button', { name: 'Check any spot' }).click();
    await page.getByRole('button', { name: 'Use the middle of the map' }).click();
    await expect(page.getByRole('region', { name: 'Check this spot' })).toBeVisible();
    await page.evaluate(() => (location.hash = '#/map/kazipur'));
    await expect(page.getByRole('region', { name: 'Check this spot' })).toHaveCount(0);
  });

  test('it moves and zooms with the keyboard', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    const map = stage(page, 'map').getByRole('application');
    await map.focus();
    const before = await map.screenshot();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('+');
    await page.waitForTimeout(1200);
    expect((await map.screenshot()).equals(before)).toBe(false);
  });
});

test.describe('before and after', () => {
  test('the line between the pictures moves by key and by mouse', async ({ page }) => {
    await open(page, 'compare', 'sariakandi');
    const line = page.getByRole('slider', { name: 'Line between the two pictures' });
    await expect(line).toBeVisible();
    await line.focus();
    const at = async () => Number(await line.getAttribute('aria-valuenow'));
    const start = await at();
    await page.keyboard.press('ArrowRight');
    await expect.poll(at).toBeGreaterThan(start);
    await page.keyboard.press('Home');
    await expect.poll(at).toBeLessThan(10);
    const box = (await line.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(800, 400, { steps: 6 });
    await page.mouse.up();
    await expect.poll(at).toBeGreaterThan(50);
  });

  test('a place without a check says so and shows no numbers', async ({ page }) => {
    await open(page, 'compare', 'arial_beel');
    await expect(stage(page, 'compare').getByText(/not.*compared|no satellite check/i).first()).toBeVisible();
    await expect(stage(page, 'compare').getByText(/\d ha/)).toHaveCount(0);
  });
});

test.describe('find my area', () => {
  test('a union is found by name and its page tells the risk and where to go', async ({ page }) => {
    await open(page, 'area');
    await page.getByLabel('Name of your union, upazila or district').fill('Testpur');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: /Testpur/ }).first().click();
    await expect(page).toHaveURL(/#\/area\/.+/);
    await expect(stage(page, 'area').getByText('Testpur, Sariakandi, Bogura').first()).toBeVisible();
    await expect(stage(page, 'area').getByText('What to do')).toBeVisible();
  });

  test('outside Bangladesh it asks for the name, not for coordinates', async ({ page, context, trouble }) => {
    trouble.expected.push(/status of 4\d\d .*\/areas\//);
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 51.5, longitude: -0.12 });
    await open(page, 'area');
    await page.getByRole('button', { name: 'Use where I am now' }).click();
    await expect(page.getByText('You seem to be outside Bangladesh.')).toBeVisible();
  });
});

test.describe('offline', () => {
  test('the app opens again without a connection, and nothing private is kept', async ({ page, context, trouble }) => {
    trouble.expected.push(/ERR_INTERNET_DISCONNECTED|ERR_FAILED/);
    await logIn(page, 'admin');
    await copyIsMade(page);
    await page.reload();
    await expect(page.getByRole('tab', { name: 'Cases' })).toBeVisible();
    const kept = () => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname)))).flat());
    // the copy is made anew after every start
    await expect.poll(async () => (await kept()).filter((p) => p.startsWith('/api/')), { timeout: 20_000 }).toEqual(['/api/v1/regions']);
    await page.waitForTimeout(6000); // and only the newest one stays
    expect((await kept()).filter((p) => p.startsWith('/api/'))).toEqual(['/api/v1/regions']);
    await context.setOffline(true);
    await page.goto('/#/community/sariakandi');
    await page.reload();
    await expect(stage(page, 'community').getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('No connection to the HydroLens server.').first()).toBeVisible();
  });
});
