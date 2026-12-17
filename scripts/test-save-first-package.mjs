// Run after python3 scripts/package-save-first.py.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { chromium } from "playwright";

const zip = fileURLToPath(new URL("../dist/Save-First.zip", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "save-first-"));
let browser;
try {
  execFileSync("unzip", ["-q", zip, "-d", tmp]);
  browser = await chromium.launch();
  const ctx = await browser.newContext({offline:true, reducedMotion:"reduce"});
  ctx.setDefaultTimeout(5000);
  const errors = [];
  ctx.on("page", p => p.on("pageerror", e => errors.push(e.message)));
  ctx.on("request", r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
  const home = await ctx.newPage();
  await home.goto(pathToFileURL(join(tmp, "Save First", "START HERE.html")).href);
  async function launch(name) {
    const [p] = await Promise.all([ctx.waitForEvent("page"), home.getByRole("link",{name}).click()]);
    await p.waitForLoadState();
    return p;
  }
  const solo = await launch(/Play the Cushion/);
  const next = p => p.click('[data-go="next"]');
  const pick = key => solo.click('.choice[data-key="' + key + '"]');
  assert.equal(await solo.getAttribute("#mode","aria-pressed"), "false");
  await next(solo);
  await pick("A");
  assert.equal(await solo.textContent("#amt"), "$40");
  await next(solo);
  await pick("A");
  await next(solo);
  assert.doesNotMatch(await solo.innerText("#stage"), /split the deposit/i);
  await solo.getByText("Set a payday reminder").click();
  await next(solo);
  await pick("B");
  await next(solo);
  assert.equal(await solo.textContent("#amt"), "$80");
  await solo.click('[data-go="repair"]');
  await next(solo);
  await pick("C");
  await next(solo);
  await pick("A");
  await next(solo);
  assert.match(await solo.innerText("#stage"), /Followed a payday reminder/);
  await next(solo);
  await solo.fill("#fsAmt","713");
  await solo.getByText("Make my card").click();
  assert.match(await solo.innerText("#cardOut"), /713/);
  assert.doesNotMatch(await solo.evaluate(()=>JSON.stringify([localStorage,sessionStorage])),/713/);

  const group = await launch(/Class game extension/);
  assert.equal(await group.getAttribute("#mode","aria-pressed"),"true");
  await next(group);
  assert.ok(await group.locator("#stage h2:focus").count());
  await group.evaluate(() => {
    window.results = [];
    const status = document.querySelector("#announce");
    new MutationObserver(() => {
      if (status.textContent) window.results.push(status.textContent);
    }).observe(status, {childList:true});
  });
  for (const key of ["a","b"]) {
    await group.keyboard.press(key);
    assert.equal(await group.textContent("#amt"),"$0");
    assert.ok(await group.locator("[data-reveal]:focus").count());
  }
  await group.keyboard.press("Enter");
  assert.equal(await group.textContent("#amt"),"$100");
  assert.ok(await group.locator(".feedback:focus").count());
  const announcements = await group.evaluate(() => window.results);
  assert.equal(announcements.length,1);
  assert.match(announcements[0], /Cushion is \$100/);
  await next(group);
  assert.ok(await group.locator("#stage h2:focus").count());
  assert.equal(await group.textContent("#announce"),"");
  await group.reload();
  assert.equal(await group.textContent("#amt"),"$100");
  const fresh = await launch(/Class game extension/);
  assert.equal(await fresh.textContent("#amt"),"$0");
  assert.ok(await fresh.getByText("Start Month 1").isVisible());
  const deck = await launch(/Start the presentation/);
  assert.equal(await deck.locator(".slide").count(),13);
  await deck.keyboard.press("ArrowRight");
  assert.equal(await deck.evaluate(()=>[...document.querySelectorAll(".slide")].indexOf(document.querySelector(".slide.active"))),1);
  await home.getByText(/Teaching notes/).click();
  assert.match(home.url(),/teaching-notes.html$/);
  assert.deepEqual(errors,[]);
  console.log("Extracted ZIP passed offline: solo cash path, private card, class reveal and restart, deck and notes.");
} finally {
  await browser?.close();
  rmSync(tmp, {recursive:true, force:true});
}
