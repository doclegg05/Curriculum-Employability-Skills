#!/usr/bin/env node
// Simulated hosted origin, fully intercepted: no production requests or submissions.
// Review findings C1 and C2 (2026-10-22): moving between teams and views in one browser
// never costs a team its session or its pending Send, and never shows it another team's.
import assert from 'node:assert/strict';
import {hold} from './bespoke-test-waits.mjs';
import {clickMenuItem} from './bespoke-test-navigation.mjs';
import {createDevServer} from './bespoke-dev-server.mjs';
import {browserType} from './bespoke-test-browser.mjs';
import catalog from '../bespoke/builder-catalog.json' with {type: 'json'};
import {defaultDesign} from '../bespoke/builder-model.mjs';
import {proxyPageFile} from './bespoke-test-proxy.mjs';
import {submissionId} from '../netlify/functions/bespoke-handoff.mjs';

const EDIT = 'K7QX-M3PD', VIEW = 'V3WQ-8RTN', OTHER = 'R4TW-9HNC';
const SESSION_KEY = 'bespoke-team-session-v3';
const PENDING_STORAGE = 'bespoke-pending-submission-v3';
const DRAFT = 'bespoke-draft-v3', PREVIOUS = 'bespoke-previous-draft-v3';
const TEAM_LINK = '#team=money-management.' + EDIT, OTHER_LINK = '#team=goal-setting.' + OTHER;
const saved = page => page.waitForFunction(() => document.querySelector('#saveBadge')?.textContent === 'Saved');
async function link(page, hash) {
  await page.evaluate(value => new Promise(resolve => {
    window.addEventListener('hashchange', () => requestAnimationFrame(() => resolve()), {once: true});
    location.hash = value;
  }), hash);
  assert.equal(new URL(page.url()).hash, '', 'access must leave the address bar promptly');
}
const REVISION = 'b'.repeat(40);
const sharedSelection = {
  schema: 'bespoke-selection/v2',
  date: '2026-11-03',
  lesson: {id: 'money-management', title: 'Money Management'},
  team: {name: 'Saved team', spokesperson: {name: 'Saved lead', email: 'saved@example.org'}},
  design: defaultDesign(catalog)
};
const TOKEN = 'a'.repeat(64), OWNER = 'b'.repeat(64);
const editSession = lessonId => JSON.stringify({lessonId, sessionToken: TOKEN, ownerId: OWNER, revision: REVISION, savedAt: '2026-11-03T14:00:00Z', baseSelectionKey: null, pendingSave: null});
const pendingReceipt = (lessonId, editCode) => JSON.stringify({stage: 'receipt', lessonId, ownerId: editCode === EDIT ? OWNER : 'c'.repeat(64), expectedRevision: REVISION, submissionId: 'sub-1', runId: null, designKey: '', notes: ''});
const server = await createDevServer({port: 0});

async function scenario(name, seed, run) {
  const browser = await browserType.launch({headless: true});
  const context = await browser.newContext();
  const errors = [], calls = [];
  try {
    await context.addInitScript(entries => {
      window.__bespokeAutosave = {enabled: false};
      // Seed once per browser, so a second tab sees what the first tab left behind.
      if (localStorage.getItem('test-seeded')) return;
      localStorage.setItem('test-seeded', '1');
      for (const [key, value] of entries) localStorage.setItem(key, value);
    }, Object.entries(seed));
    await context.route('**/*', async route => {
      const u = new URL(route.request().url());
      if (u.origin !== 'https://bespoke.test') { errors.push('Unexpected request outside test origin'); return route.abort(); }
      if (u.pathname === '/bespoke/handoff-config.json') return route.fulfill({json: {apiBase: 'https://bespoke.test/api/bespoke'}});
      if (u.pathname === '/api/bespoke') {
        const body = route.request().postDataJSON();
        calls.push({action: body.action, lessonId: body.lessonId, editCode: body.editCode, sessionToken: body.sessionToken});
        if (body.action === 'leave') return route.fulfill({json:{ok:true,left:true}});
        if (body.action === 'open') {
          if (body.editCode === 'WRNG-CODE') return route.fulfill({status: 403, json: {ok: false, error: 'code'}});
          // Include private fields even on view answers to exercise client-side redaction.
          const selection = body.lessonId === 'goal-setting' ? {
            ...sharedSelection, lesson: {id: 'goal-setting', title: 'Goal Setting'},
            team: {...sharedSelection.team, name: 'Another team'}, unspoken: 'Do not share'
          } : sharedSelection;
          return route.fulfill({json: {ok: true, access: body.editCode === VIEW ? 'view' : 'edit', sessionToken: TOKEN, ownerId: OWNER,
            revision: REVISION, savedAt: '2026-11-03T14:00:00Z', selection}});
        }
        if (body.action === 'status') return route.fulfill({json: {ok: true, status: 'processing', runId: null}});
        errors.push('Unexpected synthetic action: ' + body.action);
        return route.fulfill({status: 400, json: {ok: false}});
      }
      return proxyPageFile(route, server);
    });
    await run(context, calls, async (hash = '') => {
      const page = await context.newPage();
      page.on('dialog', dialog => dialog.accept());
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(10000);
      await page.goto('https://bespoke.test/bespoke/' + hash);
      return page;
    });
    assert.deepEqual(errors, []);
    console.log(`PASS ${name}`);
  } finally {
    await context.close();
    await browser.close();
  }
}

async function until(check, what, ms = 10000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 50))) if (check()) return;
  throw new Error('Timed out: ' + what);
}
const stored = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), key);

try {
  await scenario('C1: a builder link holding a view code keeps the team session and its pending Send',
    {[SESSION_KEY]: editSession('money-management'), [PENDING_STORAGE]: pendingReceipt('money-management', EDIT)},
    async (context, calls, open) => {
      const viewTab = await open(`#team=money-management.${VIEW}`);
      await viewTab.locator('#btnViewRefresh').waitFor();
      assert.equal((await stored(viewTab, SESSION_KEY))?.sessionToken, TOKEN, 'the stored team session still holds the issued token');
      assert.equal((await stored(viewTab, PENDING_STORAGE))?.submissionId, 'sub-1', 'the pending Send is still stored');
      assert.equal(calls.some(call => call.action === 'status' && call.editCode === VIEW), false, 'the view never checks the Send');
      await viewTab.close();
      calls.length = 0;
      const teamTab = await open();
      await teamTab.waitForFunction(() => document.querySelector('#teamSessionBar') && !document.querySelector('#teamSessionBar').hidden);
      await until(() => calls.some(call => call.action === 'status'), 'the team tab checks its pending Send');
      assert.ok(calls.some(call => call.action === 'open' && call.sessionToken === TOKEN), 'the team tab opens with its own code');
      assert.ok(calls.some(call => call.action === 'status' && call.sessionToken === TOKEN), 'the team tab checks its pending Send again');
    });

  await scenario('C2: another team in the same browser does not see a pending Send it never made',
    {[SESSION_KEY]: editSession('money-management'), [PENDING_STORAGE]: pendingReceipt('goal-setting', OTHER)},
    async (context, calls, open) => {
      const page = await open();
      await page.waitForFunction(() => document.querySelector('#teamSessionBar') && !document.querySelector('#teamSessionBar').hidden);
      await page.waitForFunction(() => document.querySelector('#teamSessionStatus')?.textContent.includes('Shared version saved'));
      assert.equal(await page.locator('#btnCheckStatus').getAttribute('hidden') !== null, true, 'no Check status for another team');
      assert.equal(calls.some(call => call.action === 'status'), false, 'no status check for another team');
      await page.locator('#stage-review').click();
      await page.locator('#workspace[data-stage=review]').waitFor();
      assert.equal(await page.getByText('Sending to Britt…').count(), 0, 'Send is not stuck on another team');
      assert.equal((await stored(page, PENDING_STORAGE))?.lessonId, 'goal-setting', 'the other team keeps its pending Send');
    });

  await scenario('C2: a pending Send made under another code for the same lesson stays hidden',
    {[SESSION_KEY]: editSession('money-management'), [PENDING_STORAGE]: pendingReceipt('money-management', OTHER)},
    async (context, calls, open) => {
      const page = await open();
      await page.waitForFunction(() => document.querySelector('#teamSessionStatus')?.textContent.includes('Shared version saved'));
      assert.equal(await page.locator('#btnCheckStatus').getAttribute('hidden') !== null, true);
      assert.equal(calls.some(call => call.action === 'status'), false);
    });

  await scenario('a refused link never takes over the editing session or writes a browser draft', {}, async (context, calls, open) => {
    const editor = await open(TEAM_LINK);
    await saved(editor);
    await editor.locator('#teamName').fill('Keep these choices');
    const before = await stored(editor, DRAFT), session = await stored(editor, SESSION_KEY);
    const bad = await open('#team=goal-setting.WRNG-CODE');
    await bad.locator('#openDialog').waitFor();
    assert.equal(new URL(bad.url()).hash, '');
    assert.deepEqual(await stored(editor, DRAFT), before);
    assert.deepEqual(await stored(editor, SESSION_KEY), session);
    assert.equal(calls.some(call => call.action === 'save'), false);
  });

  await scenario('same-tab team links set aside unsaved work for the right lesson only', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK);
    await saved(page);
    await page.locator('#teamName').fill('Work for Money Management');
    await page.locator('#stage-review').click();
    await page.locator('#coordinatorAgree').check();
    await link(page, OTHER_LINK);
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.lessonId === 'goal-setting', SESSION_KEY);
    await saved(page);
    assert.equal((await stored(page, DRAFT)).teamName, 'Another team');
    assert.equal((await stored(page, PREVIOUS)).teamName, 'Work for Money Management');
    assert.equal(await page.locator('#btnRecoverDraft').getAttribute('hidden') !== null, true);
    await page.locator('#stage-review').click();
    assert.equal(await page.locator('#coordinatorAgree').isChecked(), false);
    await link(page, TEAM_LINK);
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.lessonId === 'money-management', SESSION_KEY);
    await saved(page);
    await clickMenuItem(page, '#btnRecoverDraft');
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.teamName === 'Work for Money Management', DRAFT);
    assert.equal((await stored(page, DRAFT)).autosavePaused, true);
    assert.equal(calls.some(call => call.action === 'save'), false);
  });

  await scenario('a full pending slot keeps the original receipt check across a view in the same tab',
    {[PENDING_STORAGE]: pendingReceipt('goal-setting', OTHER)}, async (context, calls, open) => {
      const page = await open(TEAM_LINK);
      await saved(page);
      const before = await stored(page, PENDING_STORAGE);
      const receipt = submissionId(sharedSelection);
      const requests = [];
      let ready = false;
      await page.route('**/api/bespoke', async route => {
        const body = route.request().postDataJSON();
        if (!['send', 'status'].includes(body.action)) return route.fallback();
        requests.push(body);
        await route.fulfill({json: {ok: true, submissionId: receipt, status: ready ? 'received' : 'processing'}});
      });
      await page.locator('#stage-review').click();
      await page.locator('#coordinatorAgree').check();
      await page.locator('#btnSendToBritt').click();
      await page.locator('#fileStatus').filter({hasText: /processing.*keep this tab open/i}).waitFor();
      await page.locator('#sendWaitOk').click();
      await link(page, '#view=goal-setting.' + VIEW);
      await page.locator('#btnViewRefresh').waitFor();
      assert.ok(await page.locator('#btnCheckStatus').isHidden());
      await link(page, TEAM_LINK);
      await saved(page);
      await page.locator('#stage-review').click();
      await page.locator('#fileStatus').filter({hasText: /processing/}).waitFor();
      assert.ok(await page.locator('#btnSendToBritt').isDisabled());
      ready = true;
      await page.locator('#btnCheckStatus').click();
      await page.locator('#sentHeading').waitFor();
      assert.equal(requests.filter(r => r.action === 'send').length, 1);
      assert.ok(requests.some(r => r.action === 'status'));
      assert.ok(requests.filter(r => r.action === 'status').every(r => r.submissionId === receipt && r.sessionToken === TOKEN));
      assert.deepEqual(await stored(page, PENDING_STORAGE), before);
    });

  await scenario('switching the same tab to a view redacts the editor and leaves its draft intact', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK);
    await saved(page);
    await page.locator('#teamName').fill('Work for Money Management');
    const before = await stored(page, DRAFT);
    await clickMenuItem(page, '#btnHelp');
    const help = page.locator('#builderHelpContent');
    assert.equal(await help.getByRole('link').count(), 1);
    await link(page, '#view=goal-setting.' + VIEW);
    await page.locator('#btnViewRefresh').waitFor();
    assert.match(await help.innerText(), /View only.*Refresh/s);
    assert.equal(await help.getByRole('link').count(), 0, 'help cannot launch a new editor with the stored access');
    await page.locator('#btnCloseHelp').click();
    await page.locator('#stage-team').click();
    assert.equal(await page.locator('#teamName').inputValue(), 'Another team');
    assert.equal(await page.locator('#spokespersonEmail').inputValue(), '');
    assert.equal(await page.locator('#spokespersonEmail').isDisabled(), true);
    await page.locator('#stage-review').click();
    assert.doesNotMatch(await page.locator('body').innerText(), /Work for Money Management|Do not share|saved@example.org/);
    assert.deepEqual(await stored(page, DRAFT), before);
    assert.equal((await stored(page, SESSION_KEY)).lessonId, 'money-management');
    assert.equal(calls.some(call => call.action !== 'open'), false);
    await clickMenuItem(page, '#btnLeaveSession');
    await page.locator('#btnEnterTeamCode').waitFor();
    assert.equal(await page.evaluate(() => sessionStorage.getItem('bespoke-view-session')), null);
    assert.equal(await stored(page, SESSION_KEY), null);
  });

  await scenario('Back to a scrubbed view link locks the page and preserves private editor changes', {}, async (context, calls, open) => {
    const page = await open('#view=goal-setting.' + VIEW);
    await page.locator('#btnViewRefresh').waitFor();
    await link(page, TEAM_LINK);
    await saved(page);
    await page.locator('#stage-team').click();
    await page.locator('#teamName').fill('Private unsaved choices');
    await page.locator('#teamName').blur();
    const before = await stored(page, DRAFT);
    const locked = async () => {
      await page.locator('#restoreNotice').filter({hasText: /view link again/}).waitFor();
      assert.equal(await page.locator('body').getAttribute('data-access'), 'view');
      assert.ok(await page.locator('#btnSave').isDisabled());
      assert.equal(await page.locator('#teamName').inputValue(), '');
      assert.equal(await page.locator('#spokespersonEmail').inputValue(), '');
      assert.deepEqual(await stored(page, DRAFT), before);
      assert.equal((await stored(page, SESSION_KEY)).sessionToken, TOKEN);
    };
    const count = calls.length;
    await page.goBack();
    await locked();
    await page.goForward();
    await page.reload();
    await locked();
    assert.equal(calls.length, count, 'history never replays either code');
    assert.equal(before.teamName, 'Private unsaved choices');
  });

  // Headless browsers can disable the back-forward cache. Model its pageshow
  // event after a later document in the same tab has changed view access.
  for (const change of ['left view', 'replaced view', 'editor to viewer']) {
    await scenario(`restoring a cached page after ${change} hides obsolete access`, {}, async (context, calls, open) => {
      const editing = change === 'editor to viewer';
      const page = await open(editing ? TEAM_LINK : '#view=goal-setting.' + VIEW);
      if (editing) {
        await saved(page);
        await page.locator('#teamName').fill('Private edits before Back');
        await page.locator('#teamName').blur();
      } else {
        await page.locator('#btnViewRefresh').waitFor();
        await page.locator('#stage-team').click();
      }
      const before = await stored(page, DRAFT), count = calls.length;
      const resume = () => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true})));
      await resume();
      assert.equal(await page.locator('#teamName').inputValue(), editing ? 'Private edits before Back' : 'Another team');
      const next = change === 'left view' ? null : 'money-management.' + VIEW;
      await page.evaluate(value => {
        if (value) sessionStorage.setItem('bespoke-view-session', value);
        else sessionStorage.removeItem('bespoke-view-session');
      }, next);
      await resume();
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        await page.locator('#restoreNotice').filter({hasText: /view link again/}).waitFor();
        assert.equal(await page.locator('body').getAttribute('data-access'), 'view');
        assert.equal(await page.locator('#teamName').inputValue(), '');
        assert.ok(await page.locator('#btnSave').isDisabled());
        assert.ok(!await page.locator('#btnViewRefresh').isVisible());
        assert.equal(await page.evaluate(() => sessionStorage.getItem('bespoke-view-session')), next);
        assert.deepEqual(await stored(page, DRAFT), before);
        assert.equal(calls.length, count, 'restoring a page never replays an access code');
      }
    });
  }

  for (const kind of ['view', 'team']) {
    await scenario('Back cancels a delayed ' + kind + ' link for another lesson', {}, async (context, calls, open) => {
      const page = await open('#view=goal-setting.' + VIEW);
      await page.locator('#btnViewRefresh').waitFor();
      const pending = hold('open another lesson');
      await page.route('**/api/bespoke', async route => {
        await pending.wait();
        await route.fallback();
      });
      try {
        await link(page, kind === 'view' ? '#view=money-management.' + VIEW : TEAM_LINK);
        await pending.arrived;
        await page.goBack();
        const response = page.waitForResponse(r => r.url().endsWith('/api/bespoke'));
        pending.release();
        await (await response).finished();
        await page.locator('#restoreNotice').filter({hasText: /view link again/}).waitFor();
        assert.equal(await page.locator('body').getAttribute('data-access'), 'view');
        assert.equal(await page.locator('#teamName').inputValue(), '');
        assert.equal(await stored(page, SESSION_KEY), null);
        assert.equal(await stored(page, DRAFT), null);
        assert.deepEqual(calls.map(call => call.action), ['open', 'open']);
      } finally { pending.release(); }
    });
  }

  await scenario('a view link hides the previous editor before a slow Save answers', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK);
    await saved(page);
    const pending = hold('save before a team view');
    await page.route('**/api/bespoke', async route => {
      const request = route.request().postDataJSON();
      if (request.action !== 'save') return route.fallback();
      await pending.wait();
      await route.fulfill({json: {ok: true, revision: 'c'.repeat(40), selection: request.selection}});
    });
    try {
      await page.locator('#teamName').fill('Editor still saving');
      await page.locator('#btnSave').click();
      await pending.arrived;
      const before = await stored(page, DRAFT);
      await link(page, '#view=goal-setting.' + VIEW);
      await page.locator('#btnViewRefresh').waitFor();
      await page.locator('#stage-team').click();
      assert.equal(await page.locator('#teamName').inputValue(), 'Another team');
      assert.equal(await page.locator('#spokespersonEmail').inputValue(), '');
      const response = page.waitForResponse(r => r.request().method() === 'POST' && r.request().postDataJSON().action === 'save');
      pending.release();
      await (await response).finished();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.ok(await page.locator('#btnSave').isDisabled());
      assert.equal(await page.locator('#teamName').inputValue(), 'Another team');
      assert.equal(before.teamName, 'Editor still saving');
      assert.deepEqual(await stored(page, DRAFT), before);
      assert.ok((await stored(page, SESSION_KEY)).pendingSave, 'the editor can reconcile its own pending save');
    } finally { pending.release(); }
  });

  await scenario('a backup in a view cannot claim a remembered editing session on reload', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK);
    await saved(page);
    await page.locator('#teamName').fill('Keep my local work');
    const before = await stored(page, DRAFT);
    await link(page, '#view=goal-setting.' + VIEW);
    await page.locator('#btnViewRefresh').waitFor();
    // The backup matches the remembered editor, even though this tab is a viewer.
    // A file picker can return after the access mode or browser draft changes.
    await page.locator('#teamFileInput').setInputFiles({
      name: 'old-copy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(sharedSelection))
    });
    await page.locator('#fileStatus').filter({hasNotText: /Opening/}).waitFor();
    assert.equal(await page.locator('body').getAttribute('data-access'), 'view');
    assert.match(await page.locator('#fileStatus').innerText(), /team code/);
    assert.deepEqual(await stored(page, DRAFT), before);
    assert.equal(await stored(page, PREVIOUS), null);
    await page.reload();
    await page.locator('#btnViewRefresh').waitFor();
    assert.deepEqual(await stored(page, DRAFT), before);
    assert.deepEqual(calls.map(c => c.editCode), [EDIT, VIEW, VIEW]);
    await page.locator('#filesRecovery > summary').click();
    assert.equal(await page.locator('#btnHistory').isDisabled(), true);
    assert.equal(await page.locator('#btnOpenBackup').isDisabled(), true);
    assert.equal(await page.getByRole('link', {name: 'Original wizard'}).count(), 0);
    assert.equal(await page.locator('.brand[href]').count(), 0, 'a new tab must not reopen an editor');
    await link(page, TEAM_LINK);
    await page.locator('body[data-access=edit]').waitFor();
    if (!await page.locator('#filesRecovery').evaluate(menu => menu.open)) await page.locator('#filesRecovery > summary').click();
    assert.equal(await page.locator('#btnOpenBackup').isEnabled(), true);
    assert.equal(await page.getByRole('link', {name: 'Original wizard'}).isVisible(), true);
    assert.equal(await page.locator('.brand').getAttribute('href'), './');
  });

  for (const attempt of ['refused view', 'refused team', 'forgotten view']) {
    await scenario(`reloading a ${attempt} link cannot open the remembered editor`, {}, async (context, calls, open) => {
      const editor = await open(TEAM_LINK);
      await saved(editor);
      await editor.locator('#teamName').fill('Kept on the editing computer');
      const before = await stored(editor, DRAFT);
      const page = await open(attempt === 'forgotten view' ? '#view=goal-setting.' + VIEW
        : attempt === 'refused team' ? '#team=goal-setting.WRNG-CODE' : '#view=goal-setting.WRNG-CODE');
      if (attempt === 'forgotten view') {
        await page.locator('#btnViewRefresh').waitFor();
        await page.evaluate(() => sessionStorage.removeItem('bespoke-view-session'));
        await page.locator('.skip-link').focus();
        await page.keyboard.press('Enter');
      } else if (attempt === 'refused team') {
        await page.locator('#openDialog').waitFor();
      } else {
        await page.locator('#restoreNotice').waitFor();
      }
      const count = calls.length;
      const state = await page.evaluate(() => JSON.stringify(history.state));
      for (const code of [VIEW, EDIT, 'WRNG-CODE']) assert.ok(!state.includes(code));
      await page.reload();
      await page.locator('#restoreNotice').filter({hasText: /view link again/}).waitFor();
      assert.equal(await page.locator('body').getAttribute('data-access'), 'view');
      assert.equal(calls.length, count, 'no access code was replayed');
      assert.doesNotMatch(await page.locator('body').innerText(), /Kept on the editing computer|saved@example.org/);
      assert.deepEqual(await stored(page, DRAFT), before);
      assert.equal((await stored(page, SESSION_KEY)).sessionToken, TOKEN);
      await clickMenuItem(page, '#btnOpen');
      await page.locator('#openLesson').selectOption('money-management');
      await page.locator('#openEditCode').fill(EDIT);
      await page.locator('#openConfirm').click();
      await page.locator('body[data-access=edit]').waitFor();
      await page.reload();
      await page.locator('body[data-access=edit]').waitFor();
      assert.equal(await page.locator('#teamName').inputValue(), before.teamName);
    });
  }

  for (const result of ['revoked', 'empty', 'updated']) {
    await scenario(`a ${result} view response retires the old design and its open preview`,
      {[SESSION_KEY]: editSession('goal-setting')}, async (context, calls, open) => {
        const page = await open('#view=money-management.' + VIEW);
        await page.locator('#btnViewRefresh').waitFor();
        const pending = hold('refresh of the read-only design');
        await page.route('**/api/bespoke', async route => {
          await pending.wait();
          if (result === 'revoked') return route.fulfill({status: 403, json: {ok: false, error: 'code'}});
          const selection = result === 'updated' ? {...sharedSelection, team: {name: 'Changed team', spokesperson: {name: 'New lead'}}} : null;
          await route.fulfill({json: {ok: true, access: 'view', revision: selection ? 'd'.repeat(40) : null, selection}});
        });
        try {
          const present = result === 'updated';
          if (present) await page.locator('#stage-slides').click();
          await page.locator('#btnViewRefresh').click();
          await pending.arrived;
          await page.locator(present ? '#btnPresent' : '#savedChoices').click();
          const dialog = page.locator(present ? '#designReviewDialog' : '#choicesDialog');
          await dialog.waitFor();
          pending.release();
          await dialog.waitFor({state: 'hidden'});
          await page.locator('#stage-team').click();
          const name = await page.locator('#teamName').inputValue();
          assert.equal(name, present ? 'Changed team' : '');
          assert.equal(await page.locator('body').getAttribute('data-access'), 'view');
          assert.equal(await page.locator('#choicesLists').textContent(), '');
          assert.equal((await stored(page, SESSION_KEY)).lessonId, 'goal-setting');
          assert.equal(await stored(page, DRAFT), null);
          if (result === 'revoked') {
            assert.equal(await page.evaluate(() => sessionStorage.getItem('bespoke-view-session')), null);
            assert.ok(await page.locator('#btnViewRefresh').isHidden());
          }
        } finally { pending.release(); }
      });
  }

  await scenario('changing teams with a field focused cannot copy it to the new design', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK);
    await saved(page);
    await page.locator('#spokespersonEmail').fill('only-for-this-lesson@example.org');
    await link(page, OTHER_LINK);
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.lessonId === 'goal-setting', SESSION_KEY);
    await saved(page);
    assert.equal(await page.locator('#spokespersonEmail').inputValue(), 'saved@example.org');
    assert.equal((await stored(page, DRAFT)).spokespersonEmail, 'saved@example.org');
    assert.equal((await stored(page, PREVIOUS)).spokespersonEmail, 'only-for-this-lesson@example.org');
    assert.equal(calls.some(call => call.action !== 'open'), false);
  });

  await scenario('a delayed response cannot install access after the code dialog is cancelled', {}, async (context, calls, open) => {
    const page = await open(), pending = hold('Open with code');
    await page.route('**/api/bespoke', async route => { await pending.wait(); await route.fallback(); });
    try {
      await page.locator('#btnEnterTeamCode').click();
      await page.locator('#openLesson').selectOption('money-management');
      await page.locator('#openEditCode').fill(EDIT);
      await page.locator('#openConfirm').click();
      await pending.arrived;
      await page.locator('#openCancel').click();
      const reply = page.waitForResponse(response => response.url().endsWith('/api/bespoke'));
      pending.release();
      await (await reply).finished();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await stored(page, SESSION_KEY), null);
      assert.equal(await page.locator('#btnEnterTeamCode').isVisible(), true);
    } finally { pending.release(); }
  });

  await scenario('a later team link wins while an earlier open is waiting', {}, async (context, calls, open) => {
    const pending = hold('first team link');
    await context.route('**/api/bespoke', async route => {
      if (route.request().postDataJSON().lessonId === 'money-management') await pending.wait();
      await route.fallback();
    });
    try {
      const page = await open(TEAM_LINK);
      await pending.arrived;
      await link(page, OTHER_LINK);
      pending.release();
      await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.lessonId === 'goal-setting', SESSION_KEY);
      await saved(page);
      assert.equal((await stored(page, DRAFT)).teamName, 'Another team');
      assert.equal(calls.some(call => call.action !== 'open'), false);
    } finally { pending.release(); }
  });

  await scenario('a draft under a different remembered lesson cannot appear or autosave there', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK);
    await saved(page);
    await page.locator('#teamName').fill('Private to Money Management');
    const money = await stored(page, DRAFT);
    await link(page, OTHER_LINK);
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.lessonId === 'goal-setting', SESSION_KEY);
    await saved(page);
    // Simulate an interruption between remembering the session and updating the browser draft.
    await page.evaluate(([key, raw]) => localStorage.setItem(key, JSON.stringify(raw)), [DRAFT, money]);
    await page.reload();
    await page.locator('#stage-team').waitFor();
    assert.notEqual(await page.locator('#teamName').inputValue(), money.teamName);
    await saved(page);
    assert.equal(await page.locator('#teamName').inputValue(), 'Another team');
    assert.equal((await stored(page, PREVIOUS)).teamName, money.teamName);
    assert.equal((await stored(page, DRAFT)).lessonId, 'goal-setting');
    assert.equal(calls.some(call => call.action !== 'open'), false);
  });

  for (const fromView of [true, false]) {
    await scenario(`a failed draft read cannot lose edits when opening another team from a ${fromView ? 'view' : 'new link'}`, {}, async (context, calls, open) => {
      const page = await open(TEAM_LINK);
      await saved(page);
      await page.locator('#teamName').fill('Only in the browser');
      const original = await stored(page, DRAFT);
      assert.equal(original.teamName, 'Only in the browser');
      const failOnce = key => {
        const get = Storage.prototype.getItem;
        Storage.prototype.getItem = function (name) {
          if (this === localStorage && name === key) {
            Storage.prototype.getItem = get;
            throw new DOMException('Read unavailable', 'SecurityError');
          }
          return get.call(this, name);
        };
      };
      let target;
      if (fromView) {
        await link(page, '#view=money-management.' + VIEW);
        await page.locator('#btnViewRefresh').waitFor();
        await clickMenuItem(page, '#btnOpen');
        await page.locator('#openLesson').selectOption('goal-setting');
        await page.locator('#openEditCode').fill(OTHER);
        await page.evaluate(failOnce, DRAFT);
        await page.locator('#openConfirm').click();
        target = page;
      } else {
        await context.addInitScript(failOnce, DRAFT);
        target = await open(OTHER_LINK);
      }
      await target.waitForFunction(() => /could not check/i.test(document.querySelector('#openError').textContent) ||
        document.querySelector('#teamName')?.value === 'Another team');
      assert.deepEqual(await stored(target, DRAFT), original);
      assert.equal((await stored(target, SESSION_KEY)).lessonId, 'money-management');
      assert.match(await target.locator('#openError').innerText(), /could not check.*draft/i);
      await target.locator('#openLesson').selectOption('goal-setting');
      await target.locator('#openEditCode').fill(OTHER);
      await target.locator('#openConfirm').click();
      await target.locator('#openDialog').waitFor({state: 'hidden'});
      await saved(target);
      assert.equal((await stored(target, DRAFT)).teamName, 'Another team');
      assert.equal((await stored(target, PREVIOUS)).teamName, original.teamName);
      assert.ok(calls.every(call => call.action === 'open'));
    });
  }

  await scenario('blocked session storage cannot pair a different draft with the old code', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK);
    await saved(page);
    const original = await stored(page, DRAFT);
    await page.evaluate(key => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (name === key) throw new DOMException('Write blocked', 'QuotaExceededError');
        set.call(this, name, value);
      };
    }, SESSION_KEY);
    const reply = page.waitForResponse(response => response.url().endsWith('/api/bespoke'));
    await link(page, OTHER_LINK);
    await (await reply).finished();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal((await stored(page, SESSION_KEY)).lessonId, 'money-management');
    assert.deepEqual(await stored(page, DRAFT), original);
    assert.match(await page.locator('#openError').innerText(), /browser|storage/i);
    assert.equal(calls.some(call => call.action !== 'open'), false);
  });

  await scenario('a late save response cannot take access back from a different team', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK), pending = hold('first team save');
    await saved(page);
    await page.route('**/api/bespoke', async route => {
      const request = route.request().postDataJSON();
      if (request.action !== 'save') return route.fallback();
      assert.equal(request.lessonId, 'money-management');
      await pending.wait();
      await route.fulfill({json: {ok: true, revision: 'c'.repeat(40), savedAt: '2026-11-03T14:30:00Z', selection: request.selection}});
    });
    try {
      await page.locator('#teamName').fill('Earlier tab');
      await page.locator('#btnSave').click();
      await pending.arrived;
      const next = await open(OTHER_LINK);
      await saved(next);
      const session = await stored(next, SESSION_KEY), draft = await stored(next, DRAFT);
      const reply = page.waitForResponse(response => response.url().endsWith('/api/bespoke'));
      pending.release();
      await (await reply).finished();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.locator('#btnSave').isDisabled(), true);
      assert.deepEqual(await stored(next, SESSION_KEY), session);
      assert.deepEqual(await stored(next, DRAFT), draft);
      assert.equal((await stored(next, PREVIOUS)).teamName, 'Earlier tab');
      await page.locator('#openCancel').click();
      assert.equal(await page.locator('#btnLeaveSession').isDisabled(), true);
      await page.locator('#btnLeaveSession').evaluate(button => button.click());
      assert.deepEqual(await stored(next, SESSION_KEY), session, 'a retired tab cannot remove the new session');
    } finally { pending.release(); }
  });

  await scenario('a tab waiting for its first code cannot displace or leave another tab’s new session', {}, async (context, calls, open) => {
    const early = await open();
    await early.locator('#teamName').fill('Early details');
    await early.locator('#btnEnterTeamCode').click();
    await early.locator('#openLesson').selectOption('money-management');
    await early.locator('#openEditCode').fill(EDIT);
    const pending = hold('first code while a second tab opens a team');
    await early.route('**/api/bespoke', async route => {
      await pending.wait();
      await route.fallback();
    });
    try {
      await early.locator('#openConfirm').click();
      await pending.arrived;
      const active = await open(OTHER_LINK);
      await saved(active);
      await active.locator('#teamName').fill('Later private work');
      const copies = () => Promise.all([SESSION_KEY, DRAFT, PREVIOUS].map(key => stored(active, key)));
      const before = await copies();
      assert.equal(before[1].teamName, 'Later private work');
      assert.equal(before[2].teamName, 'Early details');
      pending.release();
      await early.locator('#openError').filter({hasNotText: /Checking/}).waitFor();
      assert.match(await early.locator('#openError').textContent(), /another tab/i);
      assert.deepEqual(await copies(), before);
      await early.locator('#openCancel').click();
      await clickMenuItem(early, '#btnLeaveSession');
      await early.locator('#fileStatus').filter({hasText: /another tab/i}).waitFor();
      assert.deepEqual(await copies(), before);
      assert.equal(await early.locator('#teamName').inputValue(), 'Early details');
      assert.equal(calls.some(call => call.action !== 'open'), false);
    } finally { pending.release(); }
  });

  await scenario('leaving on a second tab cannot be undone by the first tab', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK);
    await saved(page);
    const second = await open();
    await saved(second);
    await page.locator('#teamName').fill('Not yet shared');
    await clickMenuItem(second, '#btnLeaveSession');
    await second.locator('#btnEnterTeamCode').waitFor();
    await page.locator('#btnSave').evaluate(button => button.click());
    assert.equal(await stored(page, SESSION_KEY), null);
    assert.equal(await stored(page, DRAFT), null);
    assert.equal(calls.some(call => call.action === 'save'), false);
    await page.locator('#openDialog').waitFor();
    assert.equal(await page.locator('#teamName').inputValue(), '', 'the previous team is no longer on display');
    await page.locator('#openLesson').selectOption('money-management');
    await page.locator('#openEditCode').fill(EDIT);
    await page.locator('#openConfirm').click();
    await saved(page);
    await clickMenuItem(page, '#btnRecoverDraft');
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.teamName === 'Not yet shared', DRAFT);
    assert.equal((await stored(page, DRAFT)).autosavePaused, true);
    assert.equal(calls.some(call => call.action === 'save'), false);
  });

  await scenario('a team that cannot store access never leaves private edits as unclaimed work', {}, async (context, calls, open) => {
    await context.addInitScript(key => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (name === key) throw new DOMException('Storage full', 'QuotaExceededError');
        return set.call(this, name, value);
      };
    }, SESSION_KEY);
    const page = await open(TEAM_LINK);
    await saved(page);
    await page.locator('#teamName').fill('Only in this tab');
    assert.equal(await stored(page, SESSION_KEY), null);
    assert.equal(await stored(page, DRAFT), null);
    assert.match(await page.locator('#saveStatus').textContent(), /backup/i);
    assert.equal(await page.locator('#teamName').inputValue(), 'Only in this tab');
  });

  await scenario('a failed Leave request clears this browser and warns that server sign-out is unconfirmed', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK);
    await saved(page);
    await page.route('**/api/bespoke', route => route.abort('internetdisconnected'));
    await clickMenuItem(page, '#btnLeaveSession');
    await page.locator('#fileStatus').filter({hasText: /sign-out could not be confirmed/i}).waitFor();
    assert.equal(await stored(page, SESSION_KEY), null);
    assert.equal(await stored(page, DRAFT), null);
    assert.equal(await page.locator('#btnSave').isDisabled(), true);
  });

  for (const {edited, newer, expired} of [
    {edited: false, newer: false, expired: true},
    {edited: true, newer: false, expired: true},
    {edited: false, newer: true, expired: true},
    {edited: true, newer: true, expired: true},
    {edited: false, newer: true, expired: false}
  ]) {
    const work = edited ? 'new local edits' : 'earlier work set aside';
    const action = expired ? 'signing back in after expiry' : 'reloading an active session';
    await scenario(`${action} with ${newer ? 'a newer' : 'the same'} shared save preserves ${work}`, {}, async (context, calls, open) => {
      const page = await open(TEAM_LINK);
      await saved(page);
      await page.locator('#teamName').fill(work);
      if (!edited) {
        // Open backup sets the unshared changes aside and puts the saved design back on screen.
        await page.locator('#teamFileInput').setInputFiles({
          name: 'shared.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(sharedSelection))
        });
        await page.locator('#fileStatus').filter({hasText: 'Opened shared.json'}).waitFor();
      }
      const previous = await stored(page, PREVIOUS);
      const local = await stored(page, DRAFT);
      assert.equal(local.sharedRevision, edited ? undefined : REVISION);
      assert.ok(!('sessionToken' in local) && !('editCode' in local));
      if (expired) await page.evaluate(key => {
        const session = JSON.parse(localStorage.getItem(key));
        localStorage.setItem(key, JSON.stringify({...session, expiresAt: Date.now()-1000}));
      }, SESSION_KEY);
      const latest = newer ? 'Updated on another computer' : sharedSelection.team.name;
      if (newer) await page.route('**/api/bespoke', route => {
        const body = route.request().postDataJSON();
        calls.push({action: body.action});
        return route.fulfill({json: {ok: true, access: 'edit', sessionToken: TOKEN, ownerId: OWNER,
          revision: 'c'.repeat(40), savedAt: '2026-11-04T14:00:00Z',
          selection: {...sharedSelection, team: {...sharedSelection.team, name: latest}}}});
      });
      calls.length = 0;
      await page.reload();
      if (expired) {
        await page.locator('#openDialog[open]').waitFor();
        assert.equal(await stored(page, SESSION_KEY), null);
        assert.equal(await page.locator('#teamName').inputValue(), '');
        assert.equal(calls.length, 0);
        await page.reload();
        await page.locator('#openDialog[open]').waitFor();
        assert.equal(calls.length, 0);
        await page.locator('#openEditCode').fill(EDIT);
        await page.locator('#openConfirm').click();
      }
      await saved(page);
      assert.equal((await stored(page, DRAFT)).teamName, latest);
      assert.equal((await stored(page, PREVIOUS))?.teamName, work);
      if (!edited) assert.deepEqual(await stored(page, PREVIOUS), previous);
      assert.deepEqual(calls.map(call => call.action), ['open']);
      await clickMenuItem(page, '#btnRecoverDraft');
      await page.waitForFunction(name => document.querySelector('#teamName')?.value === name, work);
      assert.equal((await stored(page, DRAFT)).autosavePaused, true);
      assert.equal((await stored(page, DRAFT)).sharedRevision, undefined);
      assert.ok(calls.every(call => call.action === 'open'));
    });
  }

  await scenario('Leave clears remembered access even if the browser refuses removeItem', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK);
    await saved(page);
    await page.evaluate(() => {
      Storage.prototype.removeItem = () => { throw new DOMException('Removal blocked', 'SecurityError'); };
    });
    await clickMenuItem(page, '#btnLeaveSession');
    await page.locator('#btnEnterTeamCode').waitFor();
    assert.equal(await stored(page, SESSION_KEY), null);
    assert.equal(await stored(page, DRAFT), null);
    assert.equal(calls.filter(call => call.action === 'open').length, 1);
  });

  await scenario('Leave locks the tab and warns if the browser refuses all cleanup', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK);
    await saved(page);
    await page.evaluate(() => {
      Storage.prototype.removeItem = Storage.prototype.setItem = () => { throw new DOMException('Blocked', 'SecurityError'); };
    });
    await clickMenuItem(page, '#btnLeaveSession');
    await page.locator('#fileStatus').filter({hasText: /clear this site's data/i}).waitFor();
    assert.doesNotMatch(await page.locator('#accessBanner').innerText(), /another tab/i);
    assert.equal(await page.locator('#btnSave').isDisabled(), true);
    assert.equal(await page.locator('#teamName').inputValue(), '');
    assert.equal(calls.filter(call => call.action === 'open').length, 1);
  });

  await scenario('a return trip with changes on both teams protects the earlier recovery copy', {}, async (context, calls, open) => {
    const page = await open(TEAM_LINK);
    await saved(page);
    await page.locator('#teamName').fill('First unsaved design');
    await link(page, OTHER_LINK);
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.lessonId === 'goal-setting', SESSION_KEY);
    await saved(page);
    await page.locator('#teamName').fill('Second unsaved design');
    await link(page, TEAM_LINK);
    await page.locator('#openDialog').waitFor();
    assert.match(await page.locator('#openError').innerText(), /backup/i);
    assert.equal((await stored(page, PREVIOUS)).teamName, 'First unsaved design');
    assert.equal((await stored(page, DRAFT)).teamName, 'Second unsaved design');
    await page.locator('#openCancel').click();
    const file = page.waitForEvent('download');
    await clickMenuItem(page, '#btnDownloadBackup');
    assert.equal(await (await file).failure(), null);
    await link(page, TEAM_LINK);
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.lessonId === 'money-management', SESSION_KEY);
    await saved(page);
    assert.equal((await stored(page, PREVIOUS)).teamName, 'First unsaved design');
    await clickMenuItem(page, '#btnRecoverDraft');
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.teamName === 'First unsaved design', DRAFT);
    assert.equal(calls.some(call => call.action !== 'open'), false);
  });
} finally {
  await server.close();
}
