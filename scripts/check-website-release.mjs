// Exercise the exact staged Pages layout without contacting Pages or the team service.
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Pass the website folder created by website-release.py');
const folder = path.resolve(process.argv[2]);
const inventory = JSON.parse(readFileSync(path.join(folder, 'release-sha256.json'), 'utf8'));
const base = 'https://curriculum.test/Employability-Skills-Curriculum/';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({serviceWorkers: 'block', reducedMotion: 'reduce'});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = route.request().url().split('?')[0];
    const rel = decodeURIComponent(url.slice(base.length)) + (url.endsWith('/') ? 'index.html' : '');
    const file = path.resolve(folder, rel);
    if (!url.startsWith(base) || !Object.hasOwn(inventory, rel) ||
        !file.startsWith(folder + path.sep) || !existsSync(file)) {
      errors.push('Unexpected request: ' + url);
      return route.abort();
    }
    return route.fulfill({path: file, ...(file.endsWith('.mjs') ? {contentType: 'text/javascript'} : {})});
  });
  await page.goto(base);
  await page.waitForURL(base + 'Dashboard.html');
  await page.locator('a.module-card').first().waitFor();
  const links = await page.locator('a.module-card').evaluateAll(cards => cards.map(card => card.href));
  const ready = JSON.parse(readFileSync(path.join(folder, 'lesson-registry.json'), 'utf8')).lessons
    .filter(lesson => lesson.status === 'ready').map(lesson => new URL(lesson.path, base).href);
  assert.deepEqual(links.sort(), ready.sort());
  for (const link of links) {
    await page.goto(link);
    await page.locator('section.slide.active').waitFor();
    assert.ok(await page.locator('.slide-list > li > button.slide-item').count());
  }
  await page.goto(base + 'bespoke/index.html');
  await page.locator('#openDialog[open], #btnEnterTeamCode:visible').first().waitFor();
  assert.deepEqual(errors, []);
  console.log('Local website verified: dashboard, ' + links.length + ' lesson entry points and BeSpoke code entry.');
} finally {
  await browser.close();
}
