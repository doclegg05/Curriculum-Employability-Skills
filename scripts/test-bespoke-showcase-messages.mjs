#!/usr/bin/env node
// Browser checks from the final review: success messages use the toast and never the notice strip, Undo on
// Pick a look keeps keyboard focus, More options below 1101px lands on Sample text, and the scope line bolds
// the slide name. The rest of the showcase suite is in test-bespoke-showcase.mjs and test-bespoke-showcase-fit.mjs.
import assert from 'node:assert/strict';
import {createDevServer} from './bespoke-dev-server.mjs';
import {browserType} from './bespoke-test-browser.mjs';

const server = await createDevServer({port: 0});
const browser = await browserType.launch({headless: true});
const errors = [];
const open = async (width, height) => {
  const context = await browser.newContext({viewport: {width, height}, reducedMotion: 'reduce'});
  await context.addInitScript(() => { window.__bespokeAutosave = {enabled: false}; });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(server.baseUrl + '/bespoke/');
  await page.locator('#localPreviewNotice').waitFor({state: 'visible'});
  return {context, page};
};
const failures = [];
// Each case runs on its own, so one failure still lets the others report.
const check = async (name, body) => {
  try { await body(); console.log('ok - ' + name); }
  catch (error) { failures.push(name); console.log(`not ok - ${name}: ${error.message}`); }
};
const stripText = page => page.locator('#fileStatus').evaluate(el => el.hidden ? '' : el.textContent.trim());
const activeId = page => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);

try {
  await check('the skip link reaches the visible controls on each stage', async () => {
    for (const width of [1366, 390]) {
      const {context, page} = await open(width, 768);
      try {
        const skip = async ids => {
          await page.locator('.skip-link').focus();
          await page.keyboard.press('Enter');
          await page.waitForFunction(expected => expected.includes(document.activeElement.id), ids);
          assert.ok(await page.evaluate(() => {
            const e = document.activeElement, box = e.getBoundingClientRect();
            return e.contains(document.elementFromPoint(box.x + box.width / 2, box.y + Math.min(16, box.height / 2)));
          }), `${width}: the destination is in view and uncovered`);
        };
        await page.locator('#stage-start').click();
        await skip(['lookStageHeading']);
        await page.locator('#preset-plaque').click();
        await page.locator('#btnMakeItOurs').click();
        await skip(['selectedElement']);
        if (width === 390) assert.match(await page.locator('#selectionHelp').innerText(), /controls below/);
        await page.locator('#btnMoreOptions').click();
        await skip(['selectedElement']);
        await page.locator('#btnHideDrawer').click();
        await page.locator('#stage-review').click();
        await skip(['sendHeading', 'sendDeckHeading']);
      } finally { await context.close(); }
    }
  });
  await check('enlarged sample words on a phone keep the active field in view when the preview grows', async () => {
    const {context, page} = await open(320, 680);
    try {
      await page.addStyleTag({content: 'html{font-size:200%!important}'});
      await page.locator('#stage-start').click();
      await page.locator('#preset-plaque').click();
      await page.locator('#btnMakeItOurs').click();
      await page.locator('#modelStage .slide-title-text').press('Enter');
      assert.equal(await activeId(page), 'selectedElement');
      const words = page.locator('#context-text');
      await words.fill('A sensible next step for the group');
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      });
      assert.equal(await activeId(page), 'context-text');
      assert.ok(await words.evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.top >= -1 && r.bottom <= innerHeight + 1;
      }), 'the first and last visible lines stay in the viewport');
    } finally { await context.close(); }
  });
  await check('Undo on Pick a look toasts and keeps keyboard focus', async () => {
    const {context, page} = await open(1440, 900);
    await page.locator('#stage-start').click();
    await page.locator('#preset-fun').click();
    await page.locator('#btnUndoLook').focus();
    await page.keyboard.press('Enter');
    await page.locator('#toast').filter({hasText: /^Undid: /}).waitFor({timeout: 3000});
    assert.equal(await stripText(page), '', 'the notice strip stays hidden after Undo');
    assert.equal(await activeId(page), 'lookStageHeading', 'focus moves to the stage heading, not the page');
    await context.close();
  });
  await check('opening the shared design on reload toasts instead of using the strip', async () => {
    const {context, page} = await open(1440, 900);
    await page.locator('#btnSave').click();
    await page.locator('#toast').filter({hasText: /Local test design saved|already up to date/}).waitFor();
    await page.reload();
    await page.locator('#localPreviewNotice').waitFor({state: 'visible'});
    const opened = 'Opened the latest shared design.';
    await page.locator('#toast, #fileStatus').filter({hasText: opened}).first().waitFor({timeout: 5000});
    assert.equal(await page.locator('#toast').textContent(), opened, 'the toast says the shared design opened');
    assert.doesNotMatch(await stripText(page), /Opened the latest shared design/, 'the strip does not');
    await context.close();
  });
  await check('Download backup on Send toasts instead of using the strip', async () => {
    const {context, page} = await open(1440, 900);
    await page.locator('#stage-review').click();
    const download = page.waitForEvent('download');
    await page.evaluate(() => document.getElementById('btnDownloadBackup').click());
    await download;
    await page.locator('#toast').filter({hasText: /^Backup downloaded/}).waitFor({timeout: 3000});
    assert.equal(await stripText(page), '', 'no yellow strip above the Send stage');
    await context.close();
  });
  await check('Undo on Send clears the saved message beside the buttons', async () => {
    const {context, page} = await open(1440, 900);
    await page.locator('#stage-start').click();
    await page.locator('#preset-fun').click();
    await page.locator('#stage-review').click();
    await page.locator('#btnSendSave').click();
    const saved = /Local test design saved|already up to date/;
    await page.locator('#sendFeedback').filter({hasText: saved}).waitFor({timeout: 4000});
    await page.locator('#btnSendSave').focus();
    await page.keyboard.press('ControlOrMeta+z');
    await page.locator('#toast').filter({hasText: /^Undid: /}).waitFor({timeout: 3000});
    assert.doesNotMatch(await page.locator('#sendFeedback').textContent(), saved, 'the saved message leaves once the design changes');
    await context.close();
  });
  await check('a later edit or stage change clears the previous success without covering navigation', async () => {
    for (const width of [1280, 1024, 390]) {
      const {context, page} = await open(width, 768);
      try {
        const toast = page.locator('#toast.is-visible');
        await page.locator('#btnSave').click();
        await toast.filter({hasText: /Local test design saved|already up to date/}).waitFor();
        const clear = await toast.evaluate(el =>
          el.getBoundingClientRect().top >= document.querySelector('.app-bar').getBoundingClientRect().bottom);
        assert.ok(clear, `${width}: success is below the controls`);
        await page.locator('#teamName').fill('Later changes');
        assert.equal(await toast.count(), 0, `${width}: the previous save does not apply to the new text`);
        await page.locator('#stage-start').click();
        await page.locator('#preset-plaque').click();
        await toast.filter({hasText: /applied/}).waitFor();
        await page.locator('#btnMakeItOurs').click();
        assert.equal(await toast.count(), 0, `${width}: the previous stage leaves the editor clear`);
        assert.equal(await page.locator('#toast').textContent(), '', 'the live region stays in place, empty');
      } finally { await context.close(); }
    }
  });
  await check('More options below 1101px lands on Sample text', async () => {
    const {context, page} = await open(1024, 768);
    await page.locator('#stage-slides').click();
    await page.locator('#modelStage .slide-title-text').click();
    assert.match(await page.locator('#btnMoreOptions').innerText(), /Sample text/, 'the compact toolbar says where to edit the words');
    await page.locator('#btnMoreOptions').click();
    assert.equal(await activeId(page), 'context-text', 'Sample text takes focus');
    const placed = await page.locator('#context-text').evaluate(el => {
      const r = el.getBoundingClientRect();
      return {inMore: Boolean(el.closest('#inspectorMore')), inView: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth,
        uncovered: el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + 8))};
    });
    assert.ok(placed.inMore, 'Sample text sits in the Slide options drawer');
    assert.ok(placed.inView, 'Sample text is scrolled into the window');
    assert.ok(placed.uncovered, 'the pinned drawer bar clears the first line');
    await context.close();
  });
  await check('the scope line bolds the slide name', async () => {
    const {context, page} = await open(1440, 900);
    await page.locator('#stage-start').click();
    await page.locator('#preset-professional').click();
    await page.locator('#btnMakeItOurs').click();
    await page.locator('#workspace[data-stage=slides]').waitFor();
    await page.locator('#modelStage .slide-title-text').click();
    await page.locator('#context-color-well').click();
    await page.locator('#context-color-popover').getByRole('radio', {name: 'Gold', exact: true}).click();
    assert.deepEqual(await page.locator('#scopeLine strong').allTextContents(), ['Divider']);
    // The bold name sits in running text: one space on each side, not a flex gap (textContent cannot show this).
    const gaps = await page.locator('#scopeLine strong').evaluate(strong => {
      const glyph = (node, index) => { const range = document.createRange(); range.setStart(node, index); range.setEnd(node, index + 1); return range.getBoundingClientRect(); };
      const before = strong.previousSibling, after = strong.nextSibling, box = strong.getBoundingClientRect();
      const space = (() => { const probe = document.createElement('span'); probe.textContent = ' '; strong.after(probe); const w = probe.getBoundingClientRect().width; probe.remove(); return w; })();
      return {space, before: box.left - glyph(before, before.textContent.trimEnd().length - 1).right, after: glyph(after, after.textContent.search(/\S/)).left - box.right};
    });
    for (const side of ['before', 'after'])
      assert.ok(Math.abs(gaps[side] - gaps.space) <= 1.5, `one space ${side} the bold name: ${gaps[side].toFixed(1)}px, a space is ${gaps.space.toFixed(1)}px`);
    await context.close();
  });
  assert.deepEqual(errors, [], 'no page errors');
  assert.deepEqual(failures, [], 'every case passes');
} finally {
  await browser.close();
  await server.close?.();
}
