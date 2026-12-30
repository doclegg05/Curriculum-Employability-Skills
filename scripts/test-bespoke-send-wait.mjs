#!/usr/bin/env node
// Simulated hosted origin, fully intercepted: no production requests or submissions.
// Pressing Send to Britt takes a minute or two, so a pop-up says the click worked until the outcome is known.
import assert from 'node:assert/strict';
import {createDevServer} from './bespoke-dev-server.mjs';
import {browserType, reverseTabKey} from './bespoke-test-browser.mjs';
import {settle} from './bespoke-test-chrome.mjs';
import catalog from '../bespoke/builder-catalog.json' with {type: 'json'};
import {defaultDesign} from '../bespoke/builder-model.mjs';
import {submissionId} from '../netlify/functions/bespoke-handoff.mjs';
import {proxyPageFile} from './bespoke-test-proxy.mjs';
import {hold} from './bespoke-test-waits.mjs';
import {clickMenuItem} from './bespoke-test-navigation.mjs';

const selection = {
  schema: 'bespoke-selection/v2',
  date: '2026-10-30',
  lesson: {id: 'money-management', title: 'Money Management'},
  team: {name: 'Synthetic team', spokesperson: {name: 'Synthetic reviewer', email: 'synthetic@example.org'}},
  design: defaultDesign(catalog)
};
const receipt = submissionId(selection);
const pendingStorage = 'bespoke-pending-submission-v3';
const url = 'https://github.com/doclegg05/Curriculum-Employability-Skills/pull/123';
const POLL_WAIT = {timeout: 9000};
const server = await createDevServer({port: 0});

async function storeReply(body, replies) {
  if (body.action === 'open') return {json: {ok: true, revision: 'b'.repeat(40), savedAt: '2026-10-30T14:00:00Z', selection,
    ...(body.startSession ? {sessionToken: 'c'.repeat(64), ownerId: 'b'.repeat(64), ...replies.reopen} : {})}};
  if ((body.action === 'history' || body.action === 'openRevision') && replies[body.action]) return replies[body.action](body);
  if (body.action === 'save' && replies.save) {
    const reply = await replies.save(body);
    // Like the service, return the exact selection that was saved, including its date.
    if (reply.json?.ok) return {...reply, json: {selection: body.selection, ...reply.json}};
    return reply;
  }
  if (body.action === 'send') return replies.send(body);
  if (body.action === 'status') return replies.status(body);
  throw new Error('Unexpected synthetic action: ' + body.action);
}

const processing = (request = {}) => ({json: {ok: true, status: 'processing', submissionId: submissionId(request.selection || selection), runId: 12}});
const received = () => ({json: {ok: true, status: 'received', submissionId: receipt, runId: 12, url, revision: 'a'.repeat(40)}});

async function scenario(name, replies, run) {
  const browser = await browserType.launch({headless: true});
  const context = await browser.newContext();
  const errors = [];
  try {
    await context.addInitScript(() => {
      window.__bespokeAutosave = {enabled: false};
      if (localStorage.getItem('test-seeded')) return;
      localStorage.setItem('test-seeded', '1');
      if (!localStorage.getItem('bespoke-team-session-v3')) localStorage.setItem('bespoke-team-session-v3', JSON.stringify({lessonId: 'money-management', sessionToken:'a'.repeat(64),ownerId:'b'.repeat(64), revision: null, savedAt: null, baseSelectionKey: null, pendingSave: null}));
    });
    await context.route('**/*', async route => {
      const u = new URL(route.request().url());
      if (u.origin !== 'https://bespoke.test') { errors.push('Unexpected outbound request'); return route.abort(); }
      if (u.pathname === '/bespoke/handoff-config.json') return route.fulfill({json: {apiBase: 'https://bespoke.test/api/bespoke'}});
      if (u.pathname === '/api/bespoke') {
        const reply = await storeReply(route.request().postDataJSON(), replies);
        if (reply === null) return route.abort();
        return route.fulfill(reply);
      }
      // At teardown the context can close under a request: the helper fails that one request instead of crashing Node.
      return proxyPageFile(route, server);
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.goto('https://bespoke.test/bespoke/');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('bespoke-team-session-v3') || 'null')?.revision);
    await page.locator('#stage-review').click();
    await page.locator('#coordinatorAgree').check();
    await run(page);
    assert.deepEqual(errors, []);
    console.log(`PASS ${name}`);
  } finally {
    await context.close();
    await browser.close();
  }
}

const dialog = page => page.locator('#sendWaitDialog');
const send = page => page.locator('#btnSendToBritt').click();

try {
  {
    const held = hold('Send before the service reserves it');
    let checks = 0;
    await scenario('a second tab cannot retire a Send still on its way to the service', {
      send: async () => { await held.wait(); return received(); },
      status: () => {
        checks++;
        return {json:{ok:true, submissionId:receipt, status:'failed', reason:'unreserved'}};
      }
    }, async page => {
      const other = await page.context().newPage();
      await other.goto(page.url());
      await other.locator('#saveBadge').filter({hasText:/^Saved$/}).waitFor();
      try {
        await send(page);
        await held.arrived;
        await other.locator('#btnCheckStatus').click();
        await other.locator('#fileStatus').filter({hasText:/waiting for the send/i}).waitFor({timeout:3000});
        assert.equal(checks, 0);
        assert.ok(await other.locator('#btnSend').isDisabled());
        assert.equal(await other.evaluate(key => JSON.parse(localStorage.getItem(key)).stage, pendingStorage), 'request');
      } finally { held.release(); }
      await page.locator('#sentHeading').waitFor();
      await other.locator('#btnCheckStatus').waitFor({state:'hidden'});
    });
  }
  for (const interruption of ['offline', 'draft read failed']) {
    const calls = [];
    await scenario(`a confirmed missing reservation unlocks Send after ${interruption}`, {
      send: () => {
        calls.push('send');
        if (calls.length > 1) return received();
        return interruption === 'offline' ? null : {status:502, json:{ok:false, error:'store'}};
      },
      status: body => {
        calls.push(body.submissionId);
        return {json:{ok:true, submissionId:receipt, status:'failed', reason:'unreserved',
          message:'No review request was found. Choose Send to Britt to try again.'}};
      }
    }, async page => {
      await send(page);
      if (interruption === 'offline') {
        await page.locator('#fileStatus').filter({hasText:/could not confirm.*receipt/i}).waitFor();
        await page.locator('#btnCheckStatus').click();
      } else {
        await page.locator('#sendFeedback').filter({hasText:/could not finish/i}).waitFor();
        await send(page);
      }
      await page.locator('#sendFeedback').filter({hasText:/No review request/}).waitFor();
      assert.deepEqual(calls, ['send', receipt], 'the status check never submits');
      assert.equal(await page.evaluate(key => localStorage.getItem(key), pendingStorage), null);
      assert.ok(await page.locator('#btnCheckStatus').isHidden());
      assert.ok(await page.locator('#btnSendToBritt').isEnabled());
      await send(page);
      await page.locator('#sentHeading').waitFor();
      assert.deepEqual(calls, ['send', receipt, 'send']);
    });
  }
  const expired = {status: 403, json: {ok: false, error: 'session', message: 'Enter your team code again.'}};
  async function signInAgain(page) {
    await page.locator('#openDialog').waitFor();
    await page.locator('#openLesson').selectOption('money-management');
    await page.locator('#openEditCode').fill('TEST-2468');
    await page.locator('#openConfirm').click();
    await page.locator('#openDialog').waitFor({state: 'hidden'});
  }
  for (const reason of ['browser expiry', 'server refusal']) {
    let sends = 0;
    const key = 'bespoke-team-session-v3';
    await scenario(`a confirmed review survives ${reason} without another Send`, {
      send: () => { sends++; return received(); },
      history: () => expired
    }, async page => {
      await send(page);
      await page.locator('#sentHeading').waitFor();
      const when = await page.evaluate(k => JSON.parse(localStorage.getItem(k)).lastReceipt.receivedAt, key);
      if (reason === 'browser expiry') {
        await page.evaluate(k => {
          const saved = JSON.parse(localStorage.getItem(k));
          // Older editors kept the confirmation only inside the expiring session.
          for (const name of Object.keys(localStorage)) if (name.startsWith('bespoke-confirmed-review-')) localStorage.removeItem(name);
          localStorage.setItem(k, JSON.stringify({...saved, expiresAt: Date.now() - 1}));
        }, key);
        await page.reload();
      } else await clickMenuItem(page, '#btnHistory');
      await page.locator('#openDialog').waitFor();
      assert.equal(await page.evaluate(k => localStorage.getItem(k), key), null);
      assert.equal(await page.locator('#sentView, #sentNote, #lastReviewReceipt:visible').count(), 0);
      await signInAgain(page);
      await page.locator('#stage-review').click();
      await page.locator('#sentHeading').waitFor();
      assert.equal(await page.evaluate(k => JSON.parse(localStorage.getItem(k)).lastReceipt.receivedAt, key), when);
      await page.locator('#sentNote').fill('Please check the heading.');
      assert.equal(await page.locator('#btnSendNote').isEnabled(), true);
      assert.equal(sends, 1);
    });
  }
  for (const [change, reopen] of [
    ['another owner', {ownerId: 'd'.repeat(64)}],
    ['a newer save', {revision: 'e'.repeat(40), selection: {...selection, unspoken: 'New note after delivery'}}]
  ]) {
    await scenario(`a previous receipt never confirms ${change} after sign-in`, {
      send: received, history: () => expired, reopen
    }, async page => {
      await send(page);
      await page.locator('#sentHeading').waitFor();
      await clickMenuItem(page, '#btnHistory');
      await signInAgain(page);
      await page.locator('#stage-review').click();
      await page.locator('#coordinatorAgree').waitFor();
      assert.equal(await page.locator('#sentView, #sentNote').count(), 0);
      const line = page.locator('#lastReviewReceipt');
      if (reopen.ownerId) assert.ok(await line.isHidden());
      else assert.match(await line.innerText(), /earlier submission/);
    });
  }
  {
    let attempts = 0, checks = 0;
    await scenario('a Send refused for expiry unlocks after reload and code entry', {
      send: () => ++attempts === 1 ? expired : received(),
      status: () => { checks++; return processing(); }
    }, async page => {
      await send(page);
      await page.locator('#openDialog').waitFor();
      assert.equal(await page.evaluate(key => localStorage.getItem(key), pendingStorage), null);
      assert.match(await page.locator('#accessBanner').textContent(), /session (expired|ended).*code/i);
      assert.doesNotMatch(await page.locator('#accessBanner').textContent(), /another tab/i);
      assert.ok(!await page.evaluate(() => history.state?.bespokeView));
      await page.reload();
      await signInAgain(page);
      await page.locator('#stage-review').click();
      await page.locator('#coordinatorAgree').check();
      await send(page);
      await page.locator('#sentHeading').waitFor();
      assert.deepEqual([attempts, checks], [2, 0]);
    });
  }
  {
    let attempts = 0, checks = 0;
    await scenario('expiry while checking an accepted Send preserves its receipt across sign-in', {
      send: () => { attempts++; return processing(); },
      status: () => ++checks === 1 ? expired : received()
    }, async page => {
      await send(page);
      await page.locator('#fileStatus').filter({hasText: /processing/}).waitFor();
      await page.locator('#sendWaitOk').click();
      await page.locator('#btnCheckStatus').click();
      await page.locator('#openDialog').waitFor();
      assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).submissionId, pendingStorage), receipt);
      await signInAgain(page);
      await page.waitForFunction(key => !localStorage.getItem(key), pendingStorage);
      assert.deepEqual([attempts, checks], [1, 2]);
    });
  }
  {
    let attempts = 0;
    await scenario('an explicit dispatch refusal ends the wait and permits one new Send', {
      send: () => ++attempts === 1
        ? {json: {ok: true, status: 'failed', submissionId: receipt, message: 'The review service refused the request.'}}
        : received()
    }, async page => {
      await send(page);
      await page.locator('#sendFeedback').filter({hasText: /refused/}).waitFor();
      assert.equal(await dialog(page).isVisible(), false);
      await send(page);
      await page.locator('#sentHeading').waitFor();
      assert.equal(attempts, 2);
    });
  }
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await scenario('the pop-up opens on the click and says the click worked, then OK closes it while sending continues', {
    send: async () => { await held; return processing(); },
    status: processing
  }, async page => {
    await send(page);
    await dialog(page).waitFor();
    assert.equal(await page.locator('#sendWaitTitle').textContent(), 'Sending to Britt');
    const words = await dialog(page).textContent();
    assert.match(words, /Your click worked/);
    assert.match(words, /a minute or two/);
    assert.doesNotMatch(words, /Sent to Britt\./, 'the pop-up never claims the design arrived');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'sendWaitOk', 'the keyboard lands on OK');
    release();
    await page.locator('#sendFeedback').filter({hasText: 'Sending to Britt…'}).waitFor();
    assert.equal(await dialog(page).isVisible(), true, 'still processing, so the pop-up stays');
    await page.locator('#sendWaitOk').click();
    await dialog(page).waitFor({state: 'hidden'});
    assert.equal(await page.locator('#sendFeedback').textContent(), 'Sending to Britt…', 'closing it does not cancel the send');
    assert.ok(await page.locator('#btnSendToBritt').isDisabled());
    assert.ok(await page.locator('#btnSend').isDisabled(), 'the menu cannot submit the same work twice');
    await page.locator('#coordinatorAgree').uncheck();
    await page.locator('#coordinatorAgree').check();
    assert.ok(await page.locator('#btnSendToBritt').isDisabled(), 'toggling agreement does not unlock a second send');
    // Let the dialog finish returning focus, then move back from the first
    // saved-design control while the status button is above the viewport.
    await settle(page);
    await page.locator('#savedChoices').focus();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    assert.equal(await page.evaluate(() => document.activeElement.id), 'savedChoices');
    await page.keyboard.press(reverseTabKey);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'btnCheckStatus');
    assert.ok(await page.locator('#btnCheckStatus').evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top >= document.querySelector('.app-bar').getBoundingClientRect().bottom && r.bottom <= innerHeight;
    }), 'Check review status clears the pinned bar after Shift Tab');
  });

  let ready = false;
  await scenario('the pop-up closes by itself when the receipt arrives', {
    send: processing,
    status: () => ready ? received() : processing()
  }, async page => {
    await send(page);
    await dialog(page).waitFor();
    ready = true;
    await page.locator('#sentView').waitFor(POLL_WAIT);
    assert.equal(await dialog(page).isVisible(), false);
  });

  await scenario('a Send the service refuses closes the pop-up and shows why', {
    send: () => ({status: 502, json: {ok: false, error: 'store', message: 'The connected store could not complete this request.'}}),
    status: processing
  }, async page => {
    await send(page);
    // An outage reads in the page's plain words, with the next step (service-messages.mjs).
    await page.locator('#sendFeedback').filter({hasText: 'BeSpoke could not finish that just now.'}).waitFor();
    assert.match(await page.locator('#sendFeedback').innerText(), /tell Britt/);
    assert.equal(await dialog(page).isVisible(), false);
    assert.equal(await page.locator('#btnSendToBritt').isDisabled(), false, 'the team can retry');
  });

  {
    let attempts = 0, checks = 0;
    const limited = {status: 429, contentType: 'text/plain', body: 'Too many requests'};
    await scenario('a rate limit before Send allows retry, one during receipt checks never resends', {
      send: () => ++attempts === 1 ? limited : processing(),
      status: () => ++checks === 1 ? limited : received()
    }, async page => {
      await send(page);
      await page.locator('#sendFeedback').filter({hasText: /Send to Britt.*minute/}).waitFor();
      assert.equal(await dialog(page).isVisible(), false);
      assert.equal(await page.locator('#saveBadge').innerText(), 'Saved');
      assert.equal(attempts, 1);
      await send(page);
      await page.locator('#fileStatus').filter({hasText: /processing/}).waitFor();
      await page.locator('#sendWaitOk').click();
      await page.locator('#btnCheckStatus').click();
      await page.locator('#fileStatus').filter({hasText: /Still checking/}).waitFor();
      assert.ok(await page.locator('#btnSendToBritt').isDisabled());
      assert.equal(await page.locator('#sentHeading').isVisible(), false);
      await page.locator('#btnCheckStatus').click();
      await page.locator('#sentHeading').waitFor();
      assert.equal(attempts, 2);
      assert.equal(checks, 2);
    });
  }

  await scenario('a run that fails after processing closes the pop-up and shows why', {
    send: processing,
    status: () => ({json: {ok: true, status: 'failed', submissionId: receipt, runId: 12, message: 'The review package could not be created.'}})
  }, async page => {
    await send(page);
    await dialog(page).waitFor();
    await page.locator('#sendFeedback').filter({hasText: 'could not be created'}).waitFor(POLL_WAIT);
    assert.equal(await dialog(page).isVisible(), false);
    assert.ok(await page.locator('#btnSendToBritt').isEnabled(), 'a confirmed failure permits a deliberate retry');
  });

  for (const interrupted of ['lost reply', 'gateway error', 'storage full']) {
    const calls = [];
    let delivered = false;
    await scenario(`Check review status never resubmits after ${interrupted}`, {
      send: () => {
        calls.push('send');
        if (interrupted === 'lost reply') return null;
        if (interrupted === 'gateway error') return {status: 502, json: {ok: false, error: 'store'}};
        return processing();
      },
      status: body => {
        calls.push(body.submissionId);
        return delivered ? received() : processing();
      }
    }, async page => {
      if (interrupted === 'storage full') {
        await page.evaluate(pending => {
          const store = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (key === pending) throw new DOMException('Full', 'QuotaExceededError');
            return store.call(this, key, value);
          };
        }, pendingStorage);
      }
      await send(page);
      if (interrupted === 'storage full') {
        await page.locator('#fileStatus').filter({hasText: /keep this tab open/i}).waitFor();
        await page.locator('#sendWaitOk').click();
      } else if (interrupted === 'lost reply') {
        await page.locator('#fileStatus').filter({hasText: /could not confirm.*receipt/i}).waitFor();
        await page.reload();
        await page.locator('#fileStatus').filter({hasText: /processing/i}).waitFor();
        await page.locator('#stage-review').click();
        assert.deepEqual(calls, ['send', receipt], 'reload checks the original saved revision');
      } else {
        await page.locator('#sendFeedback').filter({hasText: /could not finish/i}).waitFor();
        await send(page);
        await page.locator('#fileStatus').filter({hasText: /processing/i}).waitFor();
        assert.deepEqual(calls, ['send', receipt], 'even a retry checks for the missing reply first');
      }
      assert.ok(await page.locator('#btnSendToBritt').isDisabled());
      delivered = true;
      await page.locator('#btnCheckStatus').click();
      await page.locator('#sentHeading').waitFor();
      assert.equal(calls.filter(call => call === 'send').length, 1);
      assert.ok(calls.slice(1).every(id => id === receipt));
      assert.ok(await page.locator('#btnSend').isDisabled(), 'the confirmed design is already sent');
    });
  }

  {
    let sends = 0, ready = false;
    await scenario('two open tabs reserve a single review, then both see its receipt', {
      send: body => { sends++; return processing(body); },
      status: () => ready ? received() : processing()
    }, async page => {
      const other = await page.context().newPage();
      await other.goto(page.url());
      await other.locator('#saveBadge').filter({hasText: /^Saved$/}).waitFor();
      await other.locator('#stage-review').click();
      await other.locator('#coordinatorAgree').check();
      // Release both clicks at the same point after calculating their real receipt IDs.
      const tabs = [page, other], gates = tabs.map(() => hold('saved review identity'));
      try {
        for (const [i, tab] of tabs.entries()) {
          await tab.exposeFunction('waitForBoth', gates[i].wait);
          await tab.evaluate(() => {
            const digest = crypto.subtle.digest.bind(crypto.subtle);
            crypto.subtle.digest = async (...args) => {
              const bytes = await digest(...args);
              await window.waitForBoth();
              return bytes;
            };
          });
        }
        await Promise.all(tabs.map(send));
        await Promise.all(gates.map(gate => gate.arrived));
      } finally {
        for (const gate of gates) gate.release();
      }
      for (const tab of tabs) {
        await tab.locator('#btnCheckStatus').waitFor();
        assert.ok(await tab.locator('#btnSendToBritt').isDisabled());
      }
      const sender = await dialog(page).isVisible() ? page : other;
      await sender.locator('#fileStatus').filter({hasText: /processing/i}).waitFor();
      assert.equal(sends, 1);
      ready = true;
      await (sender === page ? other : page).locator('#btnCheckStatus').click();
      for (const tab of tabs) {
        await tab.locator('#sentHeading').waitFor();
        assert.equal(await dialog(tab).isVisible(), false);
        assert.equal(await tab.locator('#btnCheckStatus').isVisible(), false);
      }
      assert.equal(sends, 1);
    });
  }

  for (const field of ['reviewNotes', 'teamName']) {
    await scenario(`a delayed receipt does not confirm later edits to ${field}`, {
      send: processing, status: received
    }, async page => {
      await send(page);
      await page.locator('#fileStatus').filter({hasText: /processing/}).waitFor();
      await page.locator('#sendWaitOk').click();
      if (field === 'teamName') await page.locator('#stage-team').click();
      await page.locator('#' + field).fill('Later change');
      await page.locator('#btnCheckStatus').click();
      await page.locator('#lastReviewReceipt').filter({hasText: /changed/i}).waitFor();
      assert.match(await page.locator('#toast').textContent(), /earlier version/);
      assert.equal(await page.locator('#' + field).inputValue(), 'Later change');
      await page.locator('#stage-review').click();
      await page.locator('#sentChangedNote').waitFor();
      assert.equal(await page.locator('#sentHeading').isVisible(), false);
    });
  }

  // Send saves first (Britt, 2026-11-18): a team never has to press Save and then Send.
  const SAVED_REVISION = 'c'.repeat(40);
  const savedOk = () => ({json: {ok: true, revision: SAVED_REVISION, savedAt: '2026-10-30T15:00:00Z'}});
  {
    const savedNotes = [], sentFrom = [];
    await scenario('a note typed just before Send is saved, then sent', {
      save: body => { savedNotes.push(body.selection.unspoken); return savedOk(); },
      send: body => { sentFrom.push(body.expectedRevision); return processing(body); },
      status: processing
    }, async page => {
      await page.locator('#reviewNotes').fill('Please check the title color.');
      await send(page);
      await dialog(page).waitFor();
      assert.deepEqual(savedNotes, ['Please check the title color.'], 'the note was saved before the send');
      assert.deepEqual(sentFrom, [SAVED_REVISION], 'the send is the version that was just saved');
      assert.doesNotMatch(await page.locator('#fileStatus').textContent(), /Save the current shared design/);
    });
  }
  {
    let releaseSave;
    const heldSave = new Promise(resolve => { releaseSave = resolve; });
    const sentFrom = [];
    await scenario('a click on Send while a save is running waits for it, then sends', {
      save: async () => { await heldSave; return savedOk(); },
      send: body => { sentFrom.push(body.expectedRevision); return processing(body); },
      status: processing
    }, async page => {
      await page.locator('#reviewNotes').fill('One more thing.');
      await page.locator('#btnSendSave').click();
      await page.locator('#sendFeedback').filter({hasText: 'Saving the shared design'}).waitFor();
      await send(page);
      assert.equal(await dialog(page).isVisible(), false, 'nothing is sent while the save is still running');
      assert.deepEqual(sentFrom, []);
      releaseSave();
      await dialog(page).waitFor();
      assert.deepEqual(sentFrom, [SAVED_REVISION], 'the click was not lost');
    });
  }
  {
    let releaseSave;
    const heldSave = new Promise(resolve => { releaseSave = resolve; });
    const sent = [];
    await scenario('a second click while Send is saving first does not send twice', {
      save: async () => { await heldSave; return savedOk(); },
      send: body => { sent.push(body.mutationId); return processing(body); },
      status: processing
    }, async page => {
      await page.locator('#reviewNotes').fill('Sent once.');
      await send(page);
      await page.locator('#sendFeedback').filter({hasText: 'Saving the shared design'}).waitFor();
      await send(page);
      releaseSave();
      await dialog(page).waitFor();
      await page.waitForTimeout(500);
      assert.equal(sent.length, 1, 'one click, or two, is one request to Britt');
    });
  }
  await scenario('a save that fails stops the send and says why', {
    save: () => ({status: 502, json: {ok: false, error: 'store', message: 'The connected store could not complete this request.'}}),
    send: () => { throw new Error('Nothing may be sent when the save failed.'); },
    status: processing
  }, async page => {
    await page.locator('#reviewNotes').fill('This note cannot be saved.');
    await send(page);
    await page.locator('#sendFeedback').filter({hasText: 'BeSpoke could not finish that just now.'}).waitFor();
    assert.equal(await dialog(page).isVisible(), false);
  });

  for (const change of ['failure', 'edit after click', 'withdraw acknowledgement']) {
    const saving = hold('save before sending'), calls = [];
    await scenario(`Send only proceeds with the version agreed at the click (${change})`, {
      save: async body => {
        calls.push('save');
        await saving.wait();
        return change === 'failure' ? {status: 503, json: {ok: false, error: 'store'}} : savedOk();
      },
      send: body => { calls.push('send'); return processing(body); },
      status: processing
    }, async page => {
      try {
        await page.locator('#reviewNotes').fill('Agreed text');
        if (change !== 'withdraw acknowledgement') await page.locator('#btnSendSave').click();
        await send(page);
        await saving.arrived;
        if (change === 'edit after click') await page.locator('#reviewNotes').fill('Discuss this next');
        if (change === 'withdraw acknowledgement') await page.locator('#coordinatorAgree').uncheck();
        saving.release();
        const notice = change === 'failure' ? /could not finish/ : change === 'edit after click' ? /changed.*nothing was sent/i : /SPOKES Coordinator/i;
        await page.locator('#sendFeedback').filter({hasText: notice}).waitFor();
        assert.deepEqual(calls, ['save'], 'no retry and no submission');
        assert.equal(await dialog(page).isVisible(), false);
        if (change === 'edit after click') assert.equal(await page.locator('#reviewNotes').inputValue(), 'Discuss this next');
      } finally { saving.release(); }
    });
  }

  {
    const calls = [];
    await scenario('reviewing a backup requires a deliberate Save before sending', {
      save: () => { calls.push('save'); return savedOk(); },
      send: body => { calls.push('send'); return processing(body); },
      status: processing
    }, async page => {
      page.on('dialog', dialog => dialog.accept());
      await page.locator('#teamFileInput').setInputFiles({name: 'choices.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({...selection, unspoken: 'Restored note'}))});
      await page.locator('#fileStatus').filter({hasText: /Opened choices.json/}).waitFor();
      await page.locator('#coordinatorAgree').check();
      await send(page);
      await page.locator('#sendFeedback').filter({hasText: /save for the team/i}).waitFor();
      assert.deepEqual(calls, []);
      await page.locator('#btnSendSave').click();
      await page.locator('#saveBadge').filter({hasText: /^Saved$/}).waitFor();
      await send(page);
      await dialog(page).waitFor();
      assert.deepEqual(calls, ['save', 'send']);
    });
  }

  for (const source of ['backup', 'history']) {
    const reading = hold(source), calls = [];
    const revision = 'c'.repeat(40), savedAt = '2026-10-30T13:30:00Z';
    const previous = {...selection, unspoken: 'Requested earlier version'};
    await scenario(`neither Save nor Send uses the old screen while a ${source} is opening`, {
      history: () => ({json: {ok: true, history: [{revision, savedAt}]}}),
      openRevision: async () => {
        await reading.wait();
        return {json: {ok: true, revision, savedAt, selection: previous}};
      },
      save: body => { calls.push(['save', body.selection.unspoken]); return savedOk(); },
      send: body => { calls.push(['send', body.selection.unspoken]); return processing(body); },
      status: processing
    }, async page => {
      page.on('dialog', dialog => dialog.accept());
      try {
        if (source === 'history') {
          await clickMenuItem(page, '#btnHistory');
          await page.locator('#historyPanel button').first().click();
        } else {
          await page.exposeFunction('holdRead', () => reading.wait());
          await page.evaluate(() => {
            const read = File.prototype.text;
            File.prototype.text = async function () { await window.holdRead(); return read.call(this); };
          });
          await page.locator('#teamFileInput').setInputFiles({name: 'choices.json', mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(previous))});
        }
        await reading.arrived;
        await send(page);
        await page.locator('#sendFeedback').filter({hasText: /still opening/}).waitFor();
        await page.locator('#btnSendSave').click();
        assert.deepEqual(calls, []);
        reading.release();
        await page.locator('#fileStatus').filter({hasText: /Opened choices.json|Previous choices loaded/}).waitFor();
        await page.locator('#coordinatorAgree').check();
        await send(page);
        await page.locator('#sendFeedback').filter({hasText: /save for the team/i}).waitFor();
        assert.deepEqual(calls, [], 'an explicit Save is still required');
        await page.locator('#btnSendSave').click();
        await page.locator('#saveBadge').filter({hasText: /^Saved$/}).waitFor();
        assert.deepEqual(calls, [['save', previous.unspoken]]);
      } finally { reading.release(); }
    });
  }

  for (const problem of ['wrong receipt', 'missing receipt', 'wrong processing ID', 'wrong status ID']) {
    const wrong = '2026-10-31-0000000000000000', checks = [], sent = [];
    await scenario(`an unexpected reply cannot confirm or redirect a review (${problem})`, {
      send: body => {
        sent.push(body.selection);
        if (problem === 'wrong status ID') return processing(body);
        const reply = problem === 'wrong processing ID' ? processing(body) : received();
        reply.json.submissionId = problem === 'missing receipt' ? undefined : wrong;
        return reply;
      },
      status: body => {
        checks.push(body.submissionId);
        const reply = received();
        if (problem === 'wrong status ID' && checks.length === 1) reply.json.submissionId = wrong;
        return reply;
      }
    }, async page => {
      await send(page);
      if (problem === 'wrong status ID') {
        await page.locator('#fileStatus').filter({hasText: /processing/}).waitFor();
        await page.locator('#sendWaitOk').click();
        await page.locator('#btnCheckStatus').click();
      }
      await page.locator('#fileStatus').filter({hasText: /could not confirm.*receipt/i}).waitFor();
      assert.equal(await page.locator('#sentHeading').isVisible(), false);
      const pending = await page.evaluate(name => JSON.parse(localStorage.getItem(name)), pendingStorage);
      assert.equal(pending.submissionId, receipt, 'check only the receipt for the saved selection');
      if (problem !== 'wrong status ID') assert.equal(pending.runId, null, 'do not follow the unrelated run');
      await page.locator('#btnCheckStatus').click();
      await page.locator('#sentHeading').waitFor();
      assert.ok(checks.length && checks.every(id => id === receipt));
      assert.deepEqual(sent, [selection], 'the original save including its timestamp goes to review once');
    });
  }
} finally {
  await server.close();
}
