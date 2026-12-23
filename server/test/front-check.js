// The front page in real Chrome: typed by scrolling both ways, on a computer and a small phone, with
// reduced motion, without JavaScript, and its speed on a slow processor. Run with: npm run check:front
// SCREENSHOTS=folder saves pictures along the way.

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { finish, openChrome, openPage, signInQuietly, startWithAccounts, step, until, wait, whenStuck } from "./chrome.js";
import { addUser, groqModels } from "./pretend.js";

const PORT = 8794;
const SITE = `http://localhost:${PORT}`;
const PHONE = { width: 360, height: 640, deviceScaleFactor: 2, mobile: true };
const LAPTOP = { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false };

/** A browser of its own, so the parts below can run at the same time. */
async function visitor(profile) {
  const page = await openPage(openChrome(profile));
  const picture = async (name, whole) => {
    if (!process.env.SCREENSHOTS) return;
    const { data } = await page.send("Page.captureScreenshot", whole && { captureBeyondViewport: true, clip: { x: 0, y: 0, ...whole, scale: 1 } });
    writeFileSync(join(process.env.SCREENSHOTS, `${name}.png`), Buffer.from(data, "base64"));
  };
  const size = (screen) => page.send("Emulation.setDeviceMetricsOverride", screen);
  const motion = (value) => page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] });
  const ready = () => until("the front page", () => page.read("document.body?.dataset.ready === 'yes'"), 15_000);
  const open = async () => {
    await page.send("Page.navigate", { url: "about:blank" });
    await page.send("Page.navigate", { url: SITE });
  };
  const left = () => page.read("document.querySelectorAll('main > section .unstruck').length");
  const scrollTo = async (y) => {
    await page.read(`scrollTo(0, ${y})`);
    await wait(900); // the last letters, and the flowchart's own drawing
  };
  const furthest = () => page.read("document.documentElement.scrollHeight - innerHeight");

  return { page, picture, size, motion, ready, open, left, scrollTo, furthest };
}

async function typing(name, screen) {
  const { page, picture, size, motion, ready, open, left, scrollTo, furthest } = await visitor(name);
  await size(screen);
  await motion("no-preference");
  await open();
  await ready();
  await until("the headline", () => page.read("!document.querySelector('#opening .unstruck')"));
  await wait(700);
  await picture(`${name}-00`);
  const waiting = await left();
  assert.ok(waiting > 300, "the rest waits for the reader");
  const start = await page.read("(() => { const a = document.querySelector('#start a'); const b = a.getBoundingClientRect(); return b.bottom < innerHeight && a.pathname + a.search; })()");
  assert.equal(start, "/signin?new");
  assert.equal(await page.read("getComputedStyle(document.documentElement).scrollBehavior"), "auto");

  const end = await furthest();
  const steps = Math.ceil(end / (screen.height * 0.22));
  let before = waiting;
  for (let i = 1; i <= steps; i++) {
    await scrollTo(Math.round((end * i) / steps));
    await picture(`${name}-${String(i).padStart(2, "0")}`);
    const now = await left();
    assert.ok(now <= before, "scrolling down only adds to the paper");
    before = now;
    // Nothing is typed below the rod.
    const early = await page.read(`(() => { const rod = document.getElementById("rod").getBoundingClientRect().bottom;
      return [...document.querySelectorAll(".types .word span:not(.unstruck)")].filter((n) => n.getBoundingClientRect().top > rod).length; })()`);
    assert.equal(early, 0);
    const mixed = await page.read(`[...document.querySelectorAll(".types .ink")].some((ink) =>
      /10/.test([...ink.querySelectorAll(".word span")].map((n) => (n.matches(".unstruck") ? 1 : 0)).join("")))`);
    assert.ok(!mixed, "letters are typed in order");
    assert.ok(await page.read("document.documentElement.scrollWidth <= innerWidth"), "never scrolls sideways");
  }
  assert.equal(await left(), 0, "everything has been typed at the end");
  assert.match(await page.read("document.querySelector('#chart svg').getAttribute('aria-label')"), /Reminder bhejo/);
  await scrollTo(0);
  assert.equal(await left(), waiting, "scrolling back takes it all off again");
  assert.doesNotMatch(await page.read("document.querySelector('#chart svg').getAttribute('aria-label')"), /Reminder bhejo/);
  step(`${name}: the page types itself while scrolling down, and takes it back while scrolling up`);
  if (!screen.mobile) return page;

  // Turning a phone, half-way down
  await scrollTo(1500);
  await size({ ...PHONE, width: 640, height: 360 });
  await wait(900);
  await picture("turned");
  assert.ok(await page.read("document.querySelectorAll('.types .word span:not(.unstruck)').length > 60"));
  step("turning the phone lays the page out again and keeps what was typed");
  return page;
}

async function still() {
  const { page, picture, size, motion, ready, open, left } = await visitor("still");
  await motion("reduce");
  for (const [name, screen] of [["still-phone", PHONE], ["still-laptop", LAPTOP]]) {
    await size(screen);
    await open();
    await ready();
    assert.equal(await left(), 0);
    assert.equal(await page.read("document.getAnimations().length"), 0);
    await wait(300);
    await picture(name, { width: screen.width, height: await page.read("document.documentElement.scrollHeight") });
  }
  step("reduced motion: every scene is finished and still");

  await motion("no-preference");
  await size(PHONE);
  await page.send("Emulation.setScriptExecutionDisabled", { value: true });
  await open();
  await wait(1200);
  await picture("no-script", { width: PHONE.width, height: 3000 });
  assert.equal(await page.read("getComputedStyle(document.querySelector('h1')).visibility"), "visible");
  assert.match(await page.read("document.body.innerText"), /Order aaya/);
  await page.send("Emulation.setScriptExecutionDisabled", { value: false });
  step("without JavaScript all the words are there");

  return page;
}

async function speed() {
  const { page, size, ready, open, furthest } = await visitor("speed");
  // A normal 4G phone: 9 Mbit/s, 85 ms away, with a processor a quarter as fast as this Mac's.
  await size(PHONE);
  await page.send("Network.setCacheDisabled", { cacheDisabled: true });
  await page.send("Network.emulateNetworkConditions", { offline: false, latency: 85, downloadThroughput: 9e6 / 8, uploadThroughput: 3e6 / 8 });
  await page.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await open();
  const shownAt = await until("the headline", () => page.read(`document.documentElement.classList.contains("ready")
    && !document.querySelector("h1 .unstruck") && performance.now()`), 15_000);
  console.log(`    headline typed ${(shownAt / 1000).toFixed(2)} s after opening`);
  assert.ok(shownAt < 2_500, "the headline takes too long");
  await wait(1500);

  for (const [name, screen] of [["phone", PHONE], ["laptop", LAPTOP]]) {
    await size(screen);
    await open();
    await ready();
    await wait(2500);
    await page.read(`(() => { window.frames = []; let before = 0;
      const next = (now) => { if (before) frames.push([now - before, scrollY]); before = now; requestAnimationFrame(next); }; requestAnimationFrame(next); })()`);
    const end = await furthest();
    for (const distance of [-end, end]) {
      await page.send("Input.synthesizeScrollGesture", { x: 150, y: 200, yDistance: distance, speed: 1400, gestureSourceType: screen.mobile ? "touch" : "mouse" });
    }
    const frames = (await page.read("frames")).filter(([, y], i, list) => i && y !== list[i - 1][1]);
    const seconds = frames.reduce((sum, [time]) => sum + time, 0) / 1000;
    const slow = frames.filter(([time]) => time > 25);
    console.log(`    ${name}: ${(frames.length / seconds).toFixed(1)} frames a second over ${seconds.toFixed(1)} s of scrolling, ${slow.length} late, longest ${Math.max(...frames.map(([t]) => t)).toFixed(0)} ms`
      + ` ${slow.slice(0, 8).map(([t, y]) => `${Math.round(t)}@${Math.round(y)}`).join(" ")}`);
    assert.ok(frames.length / seconds > 57, "scrolling is not smooth");
  }
  step("smooth at a quarter of the speed");
  return page;
}

async function frontDoor(world) {
  const { page, ready, open } = await visitor("door");
  // The same address, for somebody who is signed in
  await open();
  await ready();
  const reply = await fetch(SITE);
  assert.match(reply.headers.get("content-security-policy"), /default-src 'self'/);
  assert.match(reply.headers.get("cache-control"), /no-cache/);
  await page.read("document.querySelector('#start a').click()");
  await until("signing up", () => page.read("document.getElementById('title')?.textContent === 'Make an account'"));
  await open();
  await ready();
  await page.send("Page.navigate", { url: `${SITE}/icon.svg` });
  await page.send("Page.navigate", { url: `${SITE}/#error_code=otp_expired&error=access_denied` });
  await until("the sign-in page", () => page.read("location.pathname === '/signin'"));
  await signInQuietly(page, SITE, addUser(world, "asha@example.com"));
  await page.send("Page.navigate", { url: SITE });
  await until("the writing page", () => page.read("Boolean(document.getElementById('talk'))"));
  assert.equal(await page.read("location.pathname"), "/");
  step("Start writing leads to sign-up; someone signed in gets their letters at the same address");
  return page;
}

async function check() {
  const { world, server } = await startWithAccounts(PORT, groqModels);
  whenStuck(async () => server.output.slice(-800));
  const only = process.env.ONLY; // one part by itself: laptop, phone, still, door or speed
  if (only) return void await { laptop: () => typing("laptop", LAPTOP), phone: () => typing("phone", PHONE), still, door: () => frontDoor(world), speed }[only]();
  const pages = await Promise.all([typing("laptop", LAPTOP), typing("phone", PHONE), still(), frontDoor(world)]);
  pages.push(await speed()); // alone, or the others would slow it down
  for (const { problems } of pages) assert.deepEqual(problems, []);
}

await finish(check, "The front page works in Chrome.");
