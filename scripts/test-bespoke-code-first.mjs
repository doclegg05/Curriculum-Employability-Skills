#!/usr/bin/env node
// Simulated hosted origin, fully intercepted: no production requests or submissions.
// A team enters its code before it builds, and entering a code never wipes work already in the browser.
import assert from 'node:assert/strict';
import {createDevServer} from './bespoke-dev-server.mjs';
import {browserType, tabKey} from './bespoke-test-browser.mjs';
import catalog from '../bespoke/builder-catalog.json' with {type: 'json'};
import {applyPreset, defaultDesign} from '../bespoke/builder-model.mjs';
import {proxyPageFile} from './bespoke-test-proxy.mjs';

const CODE = 'K7QX-M3PD';
const SESSION_KEY = 'bespoke-team-session-v3';
const DRAFT_KEY = 'bespoke-draft-v3';
const builtDesign = applyPreset(catalog, 'modern', defaultDesign(catalog));
const sharedSelection = {
  schema: 'bespoke-selection/v2',
  date: '2026-10-30',
  lesson: {id: 'money-management', title: 'Money Management'},
  team: {name: 'Saved team', spokesperson: {name: 'Saved lead', email: 'saved@example.org'}},
  design: defaultDesign(catalog)
};
const draftBuiltBeforeTheCode = stepId => JSON.stringify({design: builtDesign, lessonId: 'money-management', teamName: 'Built first', spokespersonName: 'Lead', changes: [], redo: [], ...(stepId ? {stepId} : {})});
const server = await createDevServer({port: 0});

async function scenario(name, {draft = null, shared = null, hash = '', autosave = {enabled: false}}, run) {
  const browser = await browserType.launch({headless: true});
  const context = await browser.newContext();
  const errors = [], saves = [];
  try {
    await context.addInitScript(([key, value, autosave]) => {
      window.__bespokeAutosave = autosave;
      if (value && !localStorage.getItem(key)) localStorage.setItem(key, value);
    }, [DRAFT_KEY, draft, autosave]);
    await context.route('**/*', async route => {
      const u = new URL(route.request().url());
      if (u.pathname === '/bespoke/handoff-config.json') return route.fulfill({json: {apiBase: 'https://bespoke.test/api/bespoke'}});
      if (u.pathname === '/api/bespoke') {
        const body = route.request().postDataJSON();
        if (body.action === 'leave') return route.fulfill({json:{ok:true,left:true}});
        if (body.action === 'open') return route.fulfill({json: {ok: true, access: 'edit', sessionToken:'c'.repeat(64), ownerId:'b'.repeat(64), revision: shared ? 'b'.repeat(40) : null, savedAt: shared ? '2026-10-30T14:00:00Z' : null, selection: shared}});
        if (body.action === 'save') {
          saves.push(body.selection);
          return route.fulfill({json: {ok: true, revision: 'c'.repeat(40), savedAt: '2026-10-30T15:00:00Z', selection: body.selection}});
        }
        throw new Error('Unexpected synthetic action: ' + body.action);
      }
      return proxyPageFile(route, server);
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.goto('https://bespoke.test/bespoke/' + hash);
    await page.locator('#stage-team').waitFor();
    await run(page, saves);
    assert.deepEqual(errors, []);
    console.log(`PASS ${name}`);
  } finally {
    await context.close();
    await browser.close();
  }
}

const stage = page => page.locator('#workspace').getAttribute('data-stage');
const openDialog = page => page.locator('#openDialog');
async function enterCode(page) {
  if (!await openDialog(page).isVisible()) await page.locator('#btnEnterTeamCode').click();
  await page.locator('#openLesson').selectOption('money-management');
  await page.locator('#openEditCode').fill(CODE);
  await page.locator('#openConfirm').click();
  await openDialog(page).waitFor({state: 'hidden'});
}

try {
  await scenario('keyboard entry follows lesson, code and Open, then shows the next action on a laptop', {}, async page => {
    const active = () => page.evaluate(() => document.activeElement.id);
    await page.setViewportSize({width: 1280, height: 720});
    assert.equal(await page.locator('#lessonSelect').inputValue(), '', 'no team is assumed');
    await page.locator('#btnEnterTeamCode').focus();
    await page.keyboard.press('Enter');
    assert.equal(await active(), 'openLesson');
    await page.locator('#openLesson').selectOption('money-management');
    await page.keyboard.press(tabKey);
    assert.equal(await active(), 'openEditCode');
    await page.keyboard.type(CODE);
    await page.keyboard.press(tabKey);
    assert.equal(await active(), 'openConfirm');
    await page.keyboard.press('Enter');
    await openDialog(page).waitFor({state: 'hidden'});
    await page.locator('#savedOk').waitFor();
    assert.equal(await active(), 'savedOk');
    await page.evaluate(() => document.fonts.ready);
    const next = await page.locator('#btnNext').boundingBox();
    assert.ok(next.y >= 0 && next.y + next.height <= 720, 'Continue fits in the laptop window');
    for (const id of ['teamName', 'spokespersonEmail', 'builderName']) {
      const label = await page.locator('#' + id).evaluate(el => el.labels[0].innerText);
      assert.match(label, /optional/i);
    }
    await page.setViewportSize({width: 390, height: 844});
    const menu = await page.locator('#filesRecovery > summary').boundingBox();
    assert.ok(menu.x >= 0 && menu.x + menu.width <= 390, 'the phone can reach More actions');
  });

  await scenario('a new team cannot leave Lesson & team until its code is in', {}, async page => {
    assert.equal(await stage(page), 'team');
    await page.locator('#teamCodeFirst').waitFor();
    await page.locator('#stage-start').click();
    await openDialog(page).waitFor();
    assert.equal(await stage(page), 'team', 'a stage pill does not get past the code');
    await page.locator('#openCancel').click();
    await page.locator('#btnNext').click();
    await openDialog(page).waitFor();
    assert.equal(await stage(page), 'team', 'Continue does not get past the code');
    await page.locator('#openCancel').click();
    await page.locator('#stage-review').click();
    await openDialog(page).waitFor();
    assert.equal(await stage(page), 'team', 'jumping to Send does not get past the code');
  });

  await scenario('once the code is in, the team moves on and the prompt is gone', {}, async page => {
    await enterCode(page);
    assert.equal(await page.locator('#teamCodeFirst').count(), 0);
    await page.locator('#stage-start').click();
    await page.locator('#workspace[data-stage=start]').waitFor();
    assert.equal(await openDialog(page).isVisible(), false);
  });

  await scenario('work built before the code survives and is saved for the team', {draft: draftBuiltBeforeTheCode()}, async (page, saves) => {
    await enterCode(page);
    assert.equal(await page.locator('#teamName').inputValue(), 'Built first', 'the team details are kept');
    assert.equal(JSON.parse(await page.evaluate(key => localStorage.getItem(key), DRAFT_KEY)).design.startingPoint, 'modern', 'the design is kept');
    assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).baseSelectionKey, SESSION_KEY) === null, true, 'kept work still counts as unsaved');
    await page.locator('#btnSave').click();
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.revision, SESSION_KEY);
    assert.equal(saves.length, 1, 'Save sends the kept work to the service');
    assert.equal(saves[0].design.startingPoint, 'modern');
    assert.equal(saves[0].team.name, 'Built first');
  });

  await scenario('details alone count as unshared work until the first confirmed save', {}, async (page, saves) => {
    await enterCode(page);
    assert.equal(await page.locator('#saveBadge').isVisible(), false);
    assert.equal(await page.locator('#saveStatus').textContent(), 'No shared save yet');
    await page.locator('#spokespersonName').fill('Sample lead');
    const badge = page.locator('#saveBadge');
    assert.equal(await badge.isVisible(), true);
    assert.equal(await badge.textContent(), 'Changes not saved');
    assert.equal(saves.length, 0);
    // Let the delayed browser-draft announcement run if one was queued.
    await page.waitForTimeout(750);
    assert.equal(await page.locator('#saveLive').textContent(), '');
    await page.locator('#btnSave').click();
    await badge.filter({hasText: /^Saved$/}).waitFor();
    assert.equal(saves.length, 1);
    assert.equal(saves[0].team.spokesperson.name, 'Sample lead');
  });

  await scenario('a team with a saved design still opens that design', {draft: draftBuiltBeforeTheCode(), shared: sharedSelection}, async page => {
    await enterCode(page);
    assert.equal(await page.locator('#teamName').inputValue(), 'Saved team');
  });

  await scenario('a backup opened before code entry stays with its lesson and waits for Save', {
    autosave: {enabled: true, idleMs: 120, stepMs: 80}
  }, async (page, saves) => {
    await page.locator('#teamFileInput').setInputFiles({name: 'backup.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({...sharedSelection, design: builtDesign}))});
    await openDialog(page).waitFor();
    await page.locator('#openLesson').selectOption('goal-setting');
    await page.locator('#openEditCode').fill(CODE);
    await page.locator('#openConfirm').click();
    await page.locator('#openError').filter({hasText: /different lesson/i}).waitFor();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), SESSION_KEY), null);
    await enterCode(page);
    const restored = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), DRAFT_KEY);
    assert.equal((await restored()).autosavePaused, true);
    await page.locator('#stage-review').click();
    await page.reload();
    await page.locator('#stage-team').waitFor();
    await page.locator('#stage-team').click();
    assert.equal((await restored()).autosavePaused, true);
    assert.equal(saves.length, 0);
    await page.locator('#btnSave').click();
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.revision, SESSION_KEY);
    assert.deepEqual(saves.map(save => save.design), [builtDesign]);
    assert.equal((await restored()).autosavePaused, false);
  });

  await scenario('a private link for another lesson does not wipe work built before it', {draft: draftBuiltBeforeTheCode('team'), hash: `#team=goal-setting.${CODE}`}, async page => {
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key) || 'null')?.lessonId === 'goal-setting', SESSION_KEY);
    assert.equal(await page.locator('#teamName').inputValue(), 'Built first', 'the team details are kept');
    assert.equal(JSON.parse(await page.evaluate(key => localStorage.getItem(key), DRAFT_KEY)).design.startingPoint, 'modern', 'the design is kept');
    assert.equal(await page.locator('#lessonSelect').inputValue(), 'goal-setting', 'the link sets the lesson');
    assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).autosavePaused, DRAFT_KEY), true,
      'the spokesperson checks the unassigned work before sharing it under a different lesson');
  });

  await scenario('a lesson selected before code entry still owns its details after reload', {
    autosave: {enabled: true, idleMs: 100, stepMs: 80}
  }, async (page, saves) => {
    await page.locator('#lessonSelect').selectOption('money-management');
    await page.locator('#spokespersonName').fill('Before the code');
    await page.reload();
    await page.locator('#btnEnterTeamCode').click();
    assert.equal(await page.locator('#openLesson').inputValue(), 'money-management');
    await page.locator('#openLesson').selectOption('goal-setting');
    await page.locator('#openEditCode').fill(CODE);
    await page.locator('#openConfirm').click();
    await page.locator('#openError').filter({hasText: /different lesson/i}).waitFor();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), SESSION_KEY), null);
    assert.deepEqual(saves, []);
    await enterCode(page);
    assert.equal(await page.locator('#spokespersonName').inputValue(), 'Before the code');
    await page.locator('#btnSave').click();
    await page.locator('#saveBadge').filter({hasText: /^Saved$/}).waitFor();
    assert.deepEqual(saves.map(s => s.lesson.id), ['money-management']);
  });

  await scenario('losing a session record does not turn private work into an unassigned draft', {}, async (page, saves) => {
    await enterCode(page);
    await page.locator('#spokespersonName').fill('Private team lead');
    await page.locator('#spokespersonEmail').fill('private@example.org');
    await page.evaluate(key => localStorage.removeItem(key), SESSION_KEY);
    const raw = await page.evaluate(key => localStorage.getItem(key), DRAFT_KEY);
    assert.ok(!raw.includes(CODE), 'a draft never contains the team code');
    await page.reload();
    await openDialog(page).waitFor();
    assert.equal(await page.locator('#spokespersonName').inputValue(), '');
    assert.equal(await page.locator('#spokespersonEmail').inputValue(), '');
    await page.locator('#openLesson').selectOption('goal-setting');
    await page.locator('#openEditCode').fill(CODE);
    await page.locator('#openConfirm').click();
    await page.locator('#openError').filter({hasText: /different lesson/i}).waitFor();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), DRAFT_KEY), raw);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), SESSION_KEY), null);
    await enterCode(page);
    assert.equal(await page.locator('#spokespersonEmail').inputValue(), 'private@example.org');
    assert.deepEqual(saves, []);
    await page.locator('#btnSave').click();
    await page.locator('#saveBadge').filter({hasText: /^Saved$/}).waitFor();
    assert.deepEqual(saves.map(s => s.lesson.id), ['money-management']);
    assert.equal((await page.evaluate(key => JSON.parse(localStorage.getItem(key)), DRAFT_KEY)).sharedRevision, 'c'.repeat(40));
    for (const key of ['teamDraft', 'lessonChosen', 'sharedRevision']) assert.ok(!Object.hasOwn(saves[0], key));
  });

  await scenario('an interrupted draft read cannot bypass the team check during startup', {}, async (page, saves) => {
    await enterCode(page);
    await page.locator('#spokespersonName').fill('Private name');
    await page.locator('#spokespersonName').blur();
    await page.evaluate(key => localStorage.removeItem(key), SESSION_KEY);
    const raw = await page.evaluate(key => localStorage.getItem(key), DRAFT_KEY);
    await page.addInitScript(key => {
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (name) {
        if (this === localStorage && name === key) {
          Storage.prototype.getItem = get;
          throw new DOMException('Temporary read failure', 'SecurityError');
        }
        return get.call(this, name);
      };
    }, DRAFT_KEY);
    await page.reload();
    await page.locator('#stage-team').waitFor();
    assert.equal(await page.locator('#spokespersonName').inputValue(), '');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), DRAFT_KEY), raw);
    assert.deepEqual(saves, []);
  });

  await scenario('a draft left on a later stage still waits for the code', {draft: draftBuiltBeforeTheCode('slides')}, async page => {
    await page.locator('#teamCodeFirst').waitFor();
    assert.equal(await stage(page), 'team');
    await enterCode(page);
    await page.locator('#stage-slides').click();
    await page.locator('#workspace[data-stage=slides]').waitFor();
    assert.equal(JSON.parse(await page.evaluate(key => localStorage.getItem(key), DRAFT_KEY)).design.startingPoint, 'modern', 'the work is still there');
  });
} finally {
  await server.close();
}
