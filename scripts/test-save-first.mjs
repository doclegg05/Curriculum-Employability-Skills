// Run with --capture to refresh printed slides for this standalone segment.
// The main print command only covers registered whole lessons.
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { checkLesson, formatManifest, sourceFingerprint } from "./print-slides-lib.mjs";

const url = new URL("../lesson-Money-Management/Part-2-Save-Money-Before-You-Spend-It-Britt/save-first.html", import.meta.url);
const manifest = new URL("print/manifest.js", url);
const capture = process.argv.includes("--capture");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ offline: true, reducedMotion: "reduce" });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("requestfailed", r => {
    if (!(capture && r.url() === manifest.href) && r.failure()?.errorText !== "net::ERR_ABORTED") errors.push(r.url());
  });
  const active = page.locator(".slide.active");
  await page.goto(url.href);
  await page.evaluate(() => document.fonts.ready);
  const times = await page.locator(".cue time").allTextContents();
  assert.equal(times.length, 13);
  let end = "00:00";
  for (const range of times) {
    const [a,b] = range.split("–");
    assert.equal(a,end);
    assert.ok(b > a);
    end = b;
  }
  assert.equal(end,"12:00");
  if (capture) {
    await page.setViewportSize({width:1600,height:900});
    await page.addStyleTag({content:".sidebar,.sidebar-toggle,.nav-hint,.progress-bar{display:none!important}"});
    const pictures = [];
    for (let i=0;i<times.length;i++) {
      await page.evaluate(i => showSlide(i),i);
      const slide = i+1;
      const shot = async version => {
        const path = 'print/slide-' + slide + '-' + version + '.jpg';
        assert.ok(await active.evaluate(s => s.scrollHeight <= s.clientHeight),path);
        fs.writeFileSync(new URL(path,url),await page.screenshot({type:"jpeg",quality:88}));
        return path;
      };
      // Withhold the estimate and both outcomes from learners before the prediction.
      const student = [8,9,10].includes(slide) ? null : await shot("student");
      const disclosures = active.locator("details");
      await disclosures.evaluateAll(nodes => nodes.forEach(n=>n.open=true));
      const teacher = student && !await disclosures.count() ? student : await shot("teacher");
      pictures.push({slide,student,teacher,width:1600,height:900,title:await active.locator("h1,h2").innerText()});
    }
    fs.writeFileSync(manifest,formatManifest({version:1,lessonTitle:"Money Management · Save First",
      sourceHash:sourceFingerprint(fs.readFileSync(url),""),pictures}));
    await page.reload();
  }
  const print = checkLesson(fs.readFileSync(url),"",fs.readFileSync(manifest,"utf8"));
  assert.equal(print.ok,true,JSON.stringify(print));
  for (const [width,height] of [[1366,768],[1024,768],[375,800]]) {
    await page.setViewportSize({width,height});
    await page.reload();
    await page.evaluate(() => document.fonts.ready);
    await page.keyboard.press("Home");
    for (let i=0;i<times.length;i++) {
      assert.equal(await active.locator("time").innerText(),times[i]);
      const fits = await active.evaluate(s=>{
        const fits = () => s.scrollWidth<=s.clientWidth+1 && (innerWidth<=768 || s.scrollHeight<=s.clientHeight+1);
        const answers = [...s.querySelectorAll("details")];
        if (!fits()) return false;
        answers.forEach(a=>a.open=true);
        const result = fits();
        answers.forEach(a=>a.open=false);
        return result;
      });
      assert.ok(fits, width+"px slide "+(i+1));
      if (width===1366 && [0,6].includes(i)) {
        const v = active.locator("video");
        await v.evaluate(video=>{video.muted=true;video.playbackRate=4;return video.play()});
        await page.waitForFunction(()=>document.querySelector(".active video").ended);
        assert.ok(await v.evaluate(video=>video.textTracks[0].mode==="showing" && video.textTracks[0].cues.length>0));
      }
      if (i===6) assert.doesNotMatch(await page.locator("body").innerText(),/Still owed|Both balances say zero|repair costs \$120/i);
      if (i===7) assert.doesNotMatch(await active.innerText(),/Still owed/);
      if (i===8) assert.deepEqual(await active.locator("tbody td").allTextContents(),["$0","$0"]);
      if (i===9) assert.deepEqual(await active.locator("tbody td").allTextContents(),["$0","$0","$120","$0","$0","$120"]);
      if (i<12) {
        if (await active.locator(".advance").count()) await active.locator(".advance").click();
        else await page.keyboard.press("PageDown");
      }
    }
    await page.reload();
    assert.equal(await active.locator("time").innerText(),times.at(-1));
    await page.keyboard.press("PageUp");
    assert.equal(await active.locator("time").innerText(),times[11]);
  }
  assert.deepEqual(errors,[]);
  console.log("13 slides, 12:00, three layouts, offline videos and captions, prediction, comparison, navigation and resume passed.");
} finally { await browser.close(); }
