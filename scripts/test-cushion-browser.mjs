#!/usr/bin/env node
// Browser test for the Cushion Challenge: class mode, change pick, Back, Change this answer, reload, mode switch.
// Run outside the agent sandbox: npm install && npx playwright install chromium && node scripts/test-cushion-browser.mjs
// CHROME=/path/to/chrome overrides the Playwright browser.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const GAME = fileURLToPath(new URL("../lesson-Money-Management/Part-2-Save-Money-Before-You-Spend-It-Britt/cushion-challenge.html", import.meta.url));
const url = "file://" + GAME + "?mode=class";

(async () => {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.setDefaultTimeout(15000);
  async function clip(name, duration) {
    const v = page.locator("video");
    for (const el of [v, page.locator(".scene .next")]) {
      const box = await el.boundingBox();
      assert.ok(box.y + box.height <= 768, name + " projector fit " + (box.y + box.height));
    }
    await page.setViewportSize({width: 375, height: 800});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + " phone width");
    await page.setViewportSize({width: 1366, height: 768});
    assert.equal(await v.locator("source").getAttribute("src"), name + ".mp4");
    const caption = await v.locator("track").getAttribute("src");
    assert.equal(decodeURIComponent(caption.split(",")[1]), readFileSync(GAME.replace("cushion-challenge.html", name + ".vtt"), "utf8").trim());
    await v.evaluate(async video => {
      video.muted = true;
      video.playbackRate = 8;
      await video.play();
    });
    await page.waitForFunction(() => document.querySelector("video").ended);
    const info = await v.evaluate(video => [video.duration, video.textTracks[0].mode, video.textTracks[0].cues.length]);
    assert.ok(Math.abs(info[0] - duration) < 0.025, "AAC padding must stay under 25 ms");
    assert.deepEqual(info.slice(1), ["showing", {"save-first": 4, "flat-tire": 6, "meet-jess-intro": 10}[name]]);
  }
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.goto(url);
  const amt = () => page.textContent("#amt");
  const next = () => page.click('[data-go="next"]');
  const reveal = () => page.click("[data-reveal]");
  const key = (k) => page.keyboard.press(k);
  const log = [];

  await page.click('[data-go="intro"]');
  await clip("meet-jess-intro", 33);
  await page.click('[data-go="payday"]');
  await clip("save-first", 11);
  await next();                                   // Month 1
  await key("A"); await key("B");                 // $10 then change to $25
  assert.equal(await page.isEnabled('.choice[data-key="A"]'), true, "choices stay live before reveal");
  await reveal();
  assert.equal(await amt(), "$100"); log.push("month1 $100 after changing pick A->B");
  await key("A");
  assert.equal(await amt(), "$100", "pick locked after reveal");
  await next(); await key("C"); await reveal();   // bankon
  await next(); await key("A"); await reveal();   // auto yes
  assert.equal(await amt(), "$200");
  await next(); await key("B"); await reveal();   // planned
  await next();
  await clip("flat-tire", 15.5);
  assert.equal(await amt(), "$300");
  assert.doesNotMatch(await page.textContent("body main"), /\$120/);
  assert.doesNotMatch(await page.textContent("#announce"), /repair/i);
  await page.reload();
  assert.equal(await amt(), "$300");
  await page.click('[data-go="repair"]');
  assert.match(await page.textContent("h2"), /\$120/);
  await page.reload();
  assert.equal(await amt(), "$180"); log.push("tire month $180");
  await next(); await key("C"); await reveal();   // ask
  await next(); await key("A"); await reveal();   // refund 0
  assert.equal(await amt(), "$280");
  await next();                                   // results
  const res = await page.textContent("#stage");
  assert.match(res, /From her saving habit\$280/); assert.match(res, /Her Savings Covered the Flat Tire/);
  log.push("results habit $280, tire covered");

  for (let i = 0; i < 5; i++) await page.click('[data-go="back"]');
  assert.match(await page.textContent("h2"), /Make Saving Automatic/);
  assert.equal(await amt(), "$200"); log.push("back to Month 2 automatic: $200 point in time");
  await page.reload();
  assert.match(await page.textContent("h2"), /Make Saving Automatic/);
  assert.equal(await amt(), "$200"); log.push("reload keeps screen and cushion");

  const box = await page.locator('[data-change]').boundingBox();
  assert.ok(box.height >= 44, "change button height " + box.height);
  await page.click("[data-change]");
  assert.equal(await amt(), "$100");
  assert.equal(await page.textContent("#announce"), "This answer and the ones after it were cleared.");
  await key("B"); await reveal();                 // auto no
  assert.equal(await amt(), "$200", "hand-moved in month 2");
  await next(); assert.match(await page.textContent("h2"), /Picture Day/);
  assert.equal(await page.isEnabled('.choice[data-key="A"]'), true, "later answer was cleared");
  await key("A"); await reveal();                 // pictures from cushion
  await next();                                   // tire, busy month
  assert.equal(await amt(), "$170");
  await page.click('[data-go="repair"]');
  assert.equal(await amt(), "$50"); log.push("redo path: 200-30=170, tire -120 = $50");

  await page.click("#mode");                      // to solo with nothing pending
  await next(); await page.click('.choice[data-key="C"]');
  assert.equal(await page.isDisabled('.choice[data-key="A"]'), true, "solo pick locks at once");
  await next();
  await page.click("#mode");                      // back to class, pick pending, then switch mode
  await key("D");
  const pending = await amt();
  await page.click("#mode");
  assert.equal(await amt(), pending, "mode switch changes no money");
  assert.equal(await page.isVisible("[data-reveal]"), true, "pending pick keeps Reveal");
  log.push("mode switch keeps pending pick unrevealed");

  const live = await page.$$eval("[aria-live]", (els) => els.map((e) => e.id + ":" + e.getAttribute("aria-live")));
  assert.deepEqual(live, ["announce:polite"]);
  await page.setViewportSize({ width: 375, height: 800 });
  const backBox = await page.locator('[data-go="back"]').boundingBox();
  assert.ok(backBox.height >= 44, "back height " + backBox.height);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, "no horizontal scroll at 375px");
  log.push("phone width: back " + backBox.height + "px, no horizontal scroll");

  assert.deepEqual(errors, []);
  console.log(log.join("\n") + "\nsmoke passed, no console errors");
  await browser.close();
})().catch((e) => { console.error("SMOKE FAIL: " + e.message); process.exit(1); });
