#!/usr/bin/env node
// Synthetic workflow races only. An ephemeral loopback service and isolated browser
// contexts cannot access the user's preview, remembered team, or browser draft.
import {builderDestination, clickMenuItem, recoveryMenu, saveControl} from './bespoke-test-navigation.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { browserType, browserName } from './bespoke-test-browser.mjs';
import { createDevServer, LOCAL_PREVIEW_CODE } from './bespoke-dev-server.mjs';
import {hold} from './bespoke-test-waits.mjs';

const browser = await browserType.launch({ headless: true });
const failures = [], errors = [], external = [];
let passed = 0;
async function scenario(name, run) {
  console.log(`START ${name}`);
  const server = await createDevServer({ port: 0 });
  const contexts = [];
  const makePage = async ({ context, autosave = { enabled: false }, clock = false } = {}) => {
    if (!context) {
      context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
      contexts.push(context); context.setDefaultTimeout(10000);
      await context.addInitScript(value => { window.__bespokeAutosave = value; }, autosave);
      await context.route(/^https?:/, route => {
        if (new URL(route.request().url()).origin === server.baseUrl) return route.continue();
        external.push(route.request().url()); return route.abort();
      });
    }
    const page = await context.newPage();
    if (clock) await page.clock.install();
    page.on('pageerror', error => errors.push(`${name}: ${error.message}`));
    page.on('dialog', dialog => dialog.accept());
    await page.goto(server.baseUrl + '/bespoke/'); await ready(page);
    return page;
  };
  try { await run({ server, makePage }); console.log(`PASS ${name}`); passed++; }
  catch (error) { console.error(`FAIL ${name}\n${error.stack}`); failures.push(name); }
  finally { for (const context of contexts) await context.close(); await server.close(); }
}
async function ready(page) {
  await page.locator('#localPreviewNotice').waitFor({ state: 'visible' });
  await page.locator('#btnSave').filter({hasText:'Save test design'}).waitFor({state:'attached'});
}
const draft = page => page.evaluate(() => JSON.parse(localStorage.getItem('bespoke-draft-v3')));
const design = async page => (await draft(page)).design;
const go = builderDestination;
async function team(page) {
  await go(page, 'Start');
  await page.locator('#teamName').fill('Synthetic race review');
  await page.locator('#spokespersonName').fill('Sample Instructor');
  await page.locator('#spokespersonEmail').fill('sample@example.org');
}
async function paint(page, color) {
  await go(page, 'Shared colors'); await page.locator('#colorRole').selectOption('sidebar');
  await page.locator(`[data-color="${color}"]`).click();
}
async function save(page) {
  const reply = page.waitForResponse(response => response.url().endsWith('/api/bespoke') && response.request().postDataJSON()?.action === 'save');
  await saveControl(page).click(); const response = await reply;
  assert.equal(response.status(), 200); await page.locator('#toast').filter({ hasText: /Local test design saved|already up to date/ }).waitFor();
}
async function api(server, action = 'open') {
  const response = await fetch(server.baseUrl + '/api/bespoke', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, lessonId: 'money-management', editCode: LOCAL_PREVIEW_CODE }) });
  assert.equal(response.status, 200); return response.json();
}
async function backup(page) {
  if (!await page.locator('#btnDownloadBackup').isVisible()) await page.locator('.more-menu > summary').click();
  const event = page.waitForEvent('download'); await page.locator('#btnDownloadBackup').click();
  return JSON.parse(await fs.readFile(await (await event).path(), 'utf8'));
}
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }

try {
  await scenario('a later edit during a pending save stays local until the next confirmed save', async ({ makePage, server }) => {
    const page = await makePage(); await team(page); await save(page); await paint(page, 'mauve');
    const first = await design(page), pending = deferred(), release = deferred(); let intercepted = false;
    await page.route('**/api/bespoke', async route => {
      if (route.request().postDataJSON()?.action !== 'save' || intercepted) return route.fallback();
      intercepted = true; const response = await route.fetch(); pending.resolve(); await release.promise; await route.fulfill({ response });
    });
    await saveControl(page).click(); await pending.promise; await paint(page, 'accent');
    const latest = await design(page); release.resolve();
    await page.locator('#fileStatus').filter({ hasText: 'You made newer changes while it saved' }).waitFor();
    assert.deepEqual((await api(server)).selection.design, first);
    assert.deepEqual(await design(page), latest); assert.deepEqual((await backup(page)).design, latest);
    await save(page); assert.deepEqual((await api(server)).selection.design, latest);
  });

  await scenario('a lost save response retries the same mutation once without adding a revision', async ({ makePage, server }) => {
    const page = await makePage(); await team(page); await save(page); await paint(page, 'mauve');
    const expected = await design(page), requests = []; let lose = true;
    await page.route('**/api/bespoke', async route => {
      const payload = route.request().postDataJSON();
      if (payload?.action !== 'save') return route.fallback();
      requests.push(payload);
      if (lose) { lose = false; await route.fetch(); return route.abort('failed'); }
      return route.fallback();
    });
    await saveControl(page).click(); await page.locator('#fileStatus').filter({ hasText: /did not finish|not reach|could not|network/i }).waitFor();
    const saved = await api(server), before = (await api(server, 'history')).history;
    assert.deepEqual(saved.selection.design, expected);
    await save(page);
    assert.equal(requests.length, 2); assert.equal(requests[0].mutationId, requests[1].mutationId);
    assert.equal(requests[0].expectedRevision, requests[1].expectedRevision);
    assert.deepEqual(requests[0].selection, requests[1].selection, 'retry sends the original choices and timestamp');
    assert.equal((await api(server)).revision, saved.revision);
    assert.equal((await api(server, 'history')).history.length, before.length);
  });

  for (const next of ['new edit', 'undo', 'reload', 'competing save', 'competing save before retry']) {
    await scenario(`a lost reply followed by ${next} checks the shared revision`, async ({makePage, server}) => {
      const page = await makePage(); await team(page); await save(page);
      const original = await design(page), requests = [];
      await page.route('**/api/bespoke', async route => {
        const body = route.request().postDataJSON();
        if (body.action !== 'save') return route.fallback();
        requests.push(body);
        if (requests.length === 1) { await route.fetch(); return route.abort('failed'); }
        return route.fallback();
      });
      await paint(page, 'mauve');
      await saveControl(page).click();
      await page.locator('#saveBadge').filter({hasText: 'Save failed'}).waitFor();
      const accepted = await api(server);
      assert.equal(accepted.selection.design.roles.sidebar, 'mauve');
      if (next === 'undo') {
        await page.locator('#btnUndo').click();
        assert.deepEqual(await design(page), original);
        assert.notEqual(await page.locator('#saveBadge').textContent(), 'Saved');
      } else if (next !== 'competing save before retry') await paint(page, 'accent');
      const local = await design(page);
      if (next === 'reload') {
        await page.reload(); await ready(page);
        assert.deepEqual(await design(page), local);
        assert.equal(await page.locator('#savedUseSaved').isVisible(), false, 'the earlier save was ours');
        assert.equal((await api(server)).revision, accepted.revision);
      }
      if (next.startsWith('competing')) {
        const other = await makePage(); await paint(other, 'royal'); await save(other);
        const newer = await api(server);
        await saveControl(page).click();
        await page.locator('#savedUseSaved').waitFor();
        assert.equal((await api(server)).revision, newer.revision, 'do not overwrite the other editor');
        assert.deepEqual(await design(page), local);
      } else {
        await save(page);
        assert.equal(requests.length, 2);
        assert.notEqual(requests[0].mutationId, requests[1].mutationId);
        assert.equal(requests[1].expectedRevision, accepted.revision);
        assert.deepEqual((await api(server)).selection.design, local);
      }
    });
  }

  await scenario('loading latest after another tab changes browser storage keeps this tab in recovery', async ({ makePage, server }) => {
    const first = await makePage(); await team(first); await save(first);
    const second = await makePage({ context: first.context() });
    // The second tab edits while the first retains its own in-memory draft.
    await paint(second, 'mauve'); const secondDesign = await design(second);
    await paint(first, 'accent'); const firstDesign = (await backup(first)).design;
    assert.notDeepEqual(firstDesign, secondDesign);
    assert.deepEqual(await design(first), secondDesign, 'The first tab must not overwrite newer browser storage.');
    await save(second);
    await clickMenuItem(first, '#btnOpen');
    await first.locator('#fileStatus').filter({ hasText: 'A newer shared version exists' }).waitFor();
    await first.locator('#savedUseSaved').click();
    await first.locator('#toast').filter({ hasText: 'Opened the latest shared design.' }).waitFor();
    const recovery = await first.evaluate(() => JSON.parse(localStorage.getItem('bespoke-previous-draft-v3')));
    assert.deepEqual(recovery.design, firstDesign, 'Recovery must retain the design being replaced in this tab, not a different tab’s storage.');
    assert.deepEqual(await design(first), (await api(server)).selection.design);
    if (!await first.locator('#btnRecoverDraft').isVisible()) await first.locator('.more-menu > summary').click();
    await first.locator('#btnRecoverDraft').click(); await ready(first);
    assert.deepEqual(await design(first), firstDesign, 'The saved recovery remains usable through the actual Restore action and reload.');
  });

  for (const blocked of ['bespoke-draft-v3', 'bespoke-previous-draft-v3']) {
    await scenario(`a failed recovery write to ${blocked} keeps both drafts`, async ({makePage}) => {
      const page = await makePage(); await team(page); await save(page);
      await clickMenuItem(page, '#btnClear');
      await page.locator('#teamName').fill('Still on screen');
      const copies = () => page.evaluate(() => ['bespoke-draft-v3', 'bespoke-previous-draft-v3'].map(key => localStorage.getItem(key)));
      const before = await copies();
      assert.notEqual(before[0], before[1]);
      await page.evaluate(key => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (name, value) {
          if (name === key) throw new DOMException('Full', 'QuotaExceededError');
          return set.call(this, name, value);
        };
      }, blocked);
      await clickMenuItem(page, '#btnRecoverDraft');
      await page.locator('#fileStatus').filter({hasText: /recovery is unavailable/i}).waitFor();
      assert.deepEqual(await copies(), before);
      assert.equal(await page.locator('#teamName').inputValue(), 'Still on screen');
    });
  }

  await scenario('a stale tab cannot replace newer browser work with a recovery, reset or file', async ({makePage}) => {
    const first = await makePage(); await team(first); await save(first);
    const copy = await backup(first);
    await clickMenuItem(first, '#btnClear');
    const second = await makePage({context: first.context()});
    await second.locator('#teamName').fill('Newer browser work');
    await first.locator('#fileStatus').filter({hasText: /this tab’s draft is kept/i}).waitFor();
    assert.match(await first.locator('#saveStatus').textContent(), /another tab/i);
    const before = await draft(second);
    assert.equal(before.teamName, 'Newer browser work');
    for (const [item, reason] of [['#btnRecoverDraft', 'recover previous work'], ['#btnClear', 'start a new draft'], ['#btnOpenBackup', 'open a backup']]) {
      if (item === '#btnOpenBackup') {
        await first.locator('#teamFileInput').setInputFiles({name: 'backup.json', mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(copy))});
      } else await clickMenuItem(first, item);
      await first.locator('#fileStatus').filter({hasText: /another tab.*newer/i}).filter({hasText: reason}).waitFor();
      assert.deepEqual(await draft(second), before);
    }
  });

  for (const replacement of ['new draft', 'imported backup']) await scenario(`replacement (${replacement}) during a save keeps its explicit autosave pause`, async ({ makePage, server }) => {
    const page = await makePage({ autosave: { enabled: true, idleMs: 250, stepMs: 250 } }); await team(page); await save(page);
    const pending = deferred(), release = deferred(); let intercepted = false;
    await page.route('**/api/bespoke', async route => {
      if (route.request().postDataJSON()?.action !== 'save' || intercepted) return route.fallback();
      intercepted = true; const response = await route.fetch(); pending.resolve(); await release.promise; await route.fulfill({ response });
    });
    await paint(page, 'mauve'); await saveControl(page).click(); await pending.promise;
    const saved = await api(server);
    if (replacement === 'new draft') {
      await page.locator('.more-menu > summary').click(); await page.locator('#btnClear').click();
    } else {
      const payload = await backup(page); payload.design.roles.sidebar = 'accent'; payload.design.samples.title = 'Synthetic imported review';
      await page.locator('#teamFileInput').setInputFiles({ name: 'synthetic-race-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)) });
      await page.locator('#fileStatus').filter({ hasText: 'Opened synthetic-race-backup.json' }).waitFor();
    }
    const fresh = await draft(page); assert.equal(fresh.autosavePaused, true);
    release.resolve(); await page.waitForTimeout(1000);
    assert.equal((await api(server)).revision, saved.revision, 'Finishing the older save must not silently save the new draft.');
    assert.equal((await draft(page)).autosavePaused, true);
    assert.deepEqual(await design(page), fresh.design);
    await save(page); assert.equal((await draft(page)).autosavePaused, false);
    await page.reload(); await ready(page); assert.equal((await draft(page)).autosavePaused, false);
    const autosaved = page.waitForResponse(response => response.url().endsWith('/api/bespoke') && response.request().postDataJSON()?.action === 'save');
    await paint(page, 'royal'); assert.equal((await autosaved).status(), 200);
    assert.equal((await api(server)).selection.design.roles.sidebar, 'royal', 'Explicit Save releases the review pause across reload.');
  });

  await scenario('a delayed Use the team saved design response cannot replace a newer browser draft', async ({ makePage, server }) => {
    const page = await makePage(); await team(page); await save(page);
    const other = await makePage(); await paint(other, 'mauve'); await save(other);
    await paint(page, 'accent'); await clickMenuItem(page, '#btnOpen');
    await page.locator('#fileStatus').filter({ hasText: 'A newer shared version exists' }).waitFor();
    const pending = deferred(), release = deferred(); let intercepted = false;
    await page.route('**/api/bespoke', async route => {
      if (route.request().postDataJSON()?.action !== 'open' || intercepted) return route.fallback();
      intercepted = true; const response = await route.fetch(); pending.resolve(); await release.promise; await route.fulfill({ response });
    });
    await page.locator('#savedUseSaved').click(); await pending.promise;
    await page.locator('.more-menu > summary').click(); await page.locator('#btnClear').click();
    const current = await draft(page);
    const reply = page.waitForResponse(response => response.url().endsWith('/api/bespoke') && response.request().postDataJSON()?.action === 'open');
    release.resolve(); await reply; await page.waitForTimeout(50);
    assert.deepEqual(await design(page), current.design);
    assert.equal((await draft(page)).autosavePaused, true);
    assert.equal((await api(server)).selection.design.roles.sidebar, 'mauve');
  });

  await scenario('a file read completing while the opening notice resizes can safely redraw the screen', async ({makePage}) => {
    const page = await makePage();
    await team(page);
    const previous = await backup(page);
    await paint(page, 'mauve');
    // A real fast read intermittently completes in WebKit's resize delivery.
    // Force that precise timing. The harness also fails on any page error.
    const contents = JSON.stringify(previous);
    await page.evaluate(raw => {
      File.prototype.text = () => new Promise(resolve => {
        const observer = new ResizeObserver(() => { observer.disconnect(); resolve(raw); });
        observer.observe(document.getElementById('fileStatus'));
      });
    }, contents);
    await page.locator('#teamFileInput').setInputFiles({name: 'fast.json', mimeType: 'application/json', buffer: Buffer.from(contents)});
    await page.locator('#fileStatus').filter({hasText: 'Opened fast.json.'}).waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(await design(page), previous.design);
    assert.equal((await draft(page)).autosavePaused, true);
  });

  await scenario('opening the same file name twice never reuses the previous success', async ({makePage, server}) => {
    const page = await makePage();
    await team(page); await save(page);
    const {selection, revision} = await api(server);
    const upload = name => page.locator('#teamFileInput').setInputFiles({
      name: 'backup.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({...selection, team: {...selection.team, name}}))
    });
    const opened = page.locator('#fileStatus').filter({hasText: 'Opened backup.json.'});
    await upload('First draft'); await opened.waitFor();
    const reading = hold('second backup file');
    await page.exposeFunction('holdRead', () => reading.wait());
    await page.evaluate(() => {
      const read = File.prototype.text;
      File.prototype.text = async function () { await window.holdRead(); return read.call(this); };
    });
    try {
      await upload('Second draft'); await reading.arrived;
      assert.equal(await opened.isVisible(), false, 'the old Opened message must disappear before the second read finishes');
      assert.equal((await draft(page)).teamName, 'First draft');
      reading.release(); await opened.waitFor();
      assert.equal((await draft(page)).teamName, 'Second draft');
      assert.equal((await api(server)).revision, revision);
    } finally { reading.release(); }
  });

  for (const mismatch of ['lesson', 'revision']) await scenario(`History refuses a response for another ${mismatch}`, async ({makePage}) => {
    const page = await makePage(); await team(page); await save(page);
    await paint(page, 'mauve'); await save(page); await paint(page, 'accent');
    const before = await draft(page);
    await page.route('**/api/bespoke', async route => {
      if (route.request().postDataJSON()?.action !== 'openRevision') return route.fallback();
      const response = await route.fetch(), json = await response.json();
      if (mismatch === 'lesson') json.selection.lesson = {id: 'goal-setting', title: 'Goal Setting'};
      else json.revision = 'a'.repeat(40);
      return route.fulfill({response, json});
    });
    await clickMenuItem(page, '#btnHistory');
    await page.locator('#historyPanel button').last().click();
    await page.locator('#fileStatus').filter({hasText: /did not match/i}).waitFor();
    assert.deepEqual(await draft(page), before, 'the selection, undo history and local ownership stay unchanged');
  });

  await scenario('Previous versions identifies rapid saves, focuses the list and returns to the result', async ({makePage, server}) => {
    const page = await makePage();
    await team(page); await save(page);
    const original = await design(page);
    await paint(page, 'mauve'); await save(page);
    await paint(page, 'accent'); await save(page);
    const shared = await api(server);
    await page.route('**/api/bespoke', async route => {
      if (route.request().postDataJSON()?.action !== 'history') return route.fallback();
      const response = await route.fetch(), json = await response.json();
      for (const [i, item] of json.history.entries()) item.savedAt = i === 2 ? null : '2026-10-30T15:00:00Z';
      return route.fulfill({response, json});
    });
    await page.setViewportSize({width: 390, height: 844});
    await clickMenuItem(page, '#btnHistory');
    const panel = page.locator('#historyPanel');
    await panel.locator('button').first().waitFor();
    assert.ok(await panel.evaluate(el => el.contains(document.activeElement)));
    assert.equal(new Set(await panel.locator('li').allInnerTexts()).size, 3);
    const names = await panel.locator('button').evaluateAll(rows => rows.map(row => row.getAttribute('aria-label') || row.textContent));
    assert.ok(names.every(name => name.startsWith('Use these choices')));
    assert.equal(new Set(names).size, 3);
    assert.doesNotMatch(await panel.innerText(), /[a-f0-9]{40}/);
    await page.keyboard.press('Escape');
    assert.ok(await panel.isHidden());
    assert.ok(await page.evaluate(() => document.activeElement.matches('.more-menu > summary')));
    await clickMenuItem(page, '#btnHistory');
    await panel.locator('button').last().click();
    await page.locator('#fileStatus').filter({hasText: /Previous choices loaded/}).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'fileStatus');
    assert.deepEqual(await design(page), original);
    assert.equal((await draft(page)).autosavePaused, true);
    assert.equal((await api(server)).revision, shared.revision);
  });

  await scenario('a restore with a full recovery store points to the confirmed download', async ({makePage, server}) => {
    const page = await makePage();
    await team(page); await save(page);
    const saved = await api(server);
    await paint(page, 'mauve');
    const local = await backup(page);
    assert.equal(local.design.roles.sidebar, 'mauve');
    await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'bespoke-previous-draft-v3') throw new DOMException('Full', 'QuotaExceededError');
        return write.call(this, key, value);
      };
    });
    await clickMenuItem(page, '#btnHistory');
    await page.locator('#historyPanel button').first().click();
    const result = page.locator('#fileStatus').filter({hasText: /Previous choices loaded/});
    await result.waitFor();
    assert.match(await result.innerText(), /downloaded backup/);
    assert.doesNotMatch(await result.innerText(), /Recover previous draft/);
    assert.deepEqual(await design(page), saved.selection.design);
    assert.equal((await api(server)).revision, saved.revision);
  });

  await scenario('a pending version pauses autosave and cancel keeps the draft and resumes autosave', async ({makePage, server}) => {
    const page = await makePage({clock: true, autosave: {enabled: true, idleMs: 5000, stepMs: 5000}});
    await team(page); await save(page);
    await paint(page, 'mauve'); await save(page);
    await paint(page, 'accent');
    const current = await design(page), shared = await api(server);
    const opening = hold('earlier version');
    const calls = [];
    await page.route('**/api/bespoke', async route => {
      const {action} = route.request().postDataJSON();
      if (action === 'openRevision' || action === 'save') calls.push(action);
      if (action === 'openRevision') await opening.wait();
      return route.fallback();
    });
    try {
      await clickMenuItem(page, '#btnHistory');
      const versions = page.locator('#historyPanel button');
      await versions.last().click();
      await opening.arrived;
      await page.clock.fastForward(5100);
      await versions.first().evaluate(button => button.click());
      await clickMenuItem(page, '#btnHistory');
      await page.locator('#historyPanel').waitFor({state: 'hidden'});
      const reply = action => page.waitForResponse(r => r.url().endsWith('/api/bespoke') && r.request().postDataJSON().action === action);
      const cancelled = reply('openRevision');
      opening.release(); await cancelled;
      assert.deepEqual(calls, ['openRevision']);
      assert.equal((await api(server)).revision, shared.revision);
      assert.deepEqual(await design(page), current);
      const saving = reply('save');
      await page.clock.fastForward(5100);
      assert.equal((await saving).status(), 200);
      assert.deepEqual((await api(server)).selection.design, current);
      assert.deepEqual(calls, ['openRevision', 'save']);
    } finally { opening.release(); }
  });

  await scenario('stale history requests collapse the panel and its accessible trigger together', async ({ makePage }) => {
    const page = await makePage(); await team(page); await save(page);
    const assertClosed = async () => {
      await page.locator('#historyPanel').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#btnHistory').getAttribute('aria-expanded'), 'false');
      assert.equal(await page.locator('#btnHistory').textContent(), 'Previous versions');
    };
    const newDraft = async () => {
      if (!await page.locator('#btnClear').isVisible()) await page.locator('.more-menu > summary').click();
      await page.locator('#btnClear').click();
      await recoveryMenu(page, false);
    };
    // A list response arriving after replacement must restore the disclosure state.
    const pending = deferred(), release = deferred(); let held = false;
    await page.route('**/api/bespoke', async route => {
      if (route.request().postDataJSON()?.action !== 'history' || held) return route.fallback();
      held = true; const response = await route.fetch(); pending.resolve(); await release.promise; await route.fulfill({ response });
    });
    await clickMenuItem(page, '#btnHistory'); await pending.promise;
    await newDraft(); release.resolve(); await assertClosed();
    // Previously rendered revision buttons also become stale after replacement.
    await clickMenuItem(page, '#btnHistory'); await page.locator('#historyPanel button').first().waitFor();
    await newDraft(); await page.locator('#historyPanel button').first().click(); await assertClosed();
    // A revision response arriving after replacement preserves the new draft too.
    await clickMenuItem(page, '#btnHistory'); await page.locator('#historyPanel button').first().waitFor();
    const revisionPending = deferred(), revisionRelease = deferred();
    await page.route('**/api/bespoke', async route => {
      if (route.request().postDataJSON()?.action !== 'openRevision') return route.fallback();
      const response = await route.fetch(); revisionPending.resolve(); await revisionRelease.promise; await route.fulfill({ response });
    });
    await page.locator('#historyPanel button').first().click(); await revisionPending.promise;
    await newDraft(); const current = await design(page); revisionRelease.resolve(); await assertClosed();
    assert.deepEqual(await design(page), current);
  });
} finally { await browser.close(); }
assert.deepEqual(errors, [], `Browser errors: ${errors.join('; ')}`);
assert.deepEqual(external, [], `External requests: ${external.join('; ')}`);
console.log(`${browserName}: ${passed} workflow race scenarios passed; ${failures.length} failed.`);
if (failures.length) process.exitCode = 1;
