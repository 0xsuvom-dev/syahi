// Home, the key guide, the tune and the dripping name in real Chrome, on a laptop and a small phone:
// what moves, that nothing covers the words, that everything stops, and that it stays smooth.
// Needs no key. Run with: npm run check:home. SCREENSHOTS=folder saves pictures along the way.

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import * as L from "../../web/js/core/letter.js";
import { finish, openChrome, openPage, signInQuietly, startWithAccounts, step, until, wait, whenStuck } from "./chrome.js";
import { addUser, GOOD_KEY, groqModels } from "./pretend.js";

const PORT = 8795;
const SITE = `http://localhost:${PORT}`;
const SIZES = {
  phone: { width: 360, height: 640, deviceScaleFactor: 2, mobile: true },
  laptop: { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false },
};

const words = (text) => ({ type: "text", text, words: text.split(" ").map((word) => ({ text: word, level: 0.5, pauseBefore: "none" })) });
const CHART = { type: "diagram", title: "", nodes: [{ id: "1", label: "Order aaya", shape: "ellipse" }, { id: "2", label: "Pack karo", shape: "box" }], edges: [{ from: "1", to: "2", label: "" }] };
const TABLE = { type: "table", columns: ["Day", "Subject"], rows: [["Mon", "Biology"], ["Tue", "Maths"]] };
const make = (pieces, daysAgo) => ({ ...L.addPieces(L.createLetter(), pieces), updatedAt: Date.now() - daysAgo * 86_400_000 });
const notes = [
  L.setStamp(make([{ type: "title", text: "Exam week" }, words("Kal subah jaldi uthna hai."), TABLE], 0), "postmark"),
  make([words("Order ka plan"), CHART], 0.01),
  make([words("Ek bahut lamba naam jo ek line mein kabhi nahi aayega chahe kuch bhi ho jaye")], 0.02),
  ...Array.from({ length: 21 }, (_, i) => make([{ type: "title", text: `Purani note ${i + 1}` }, words("Yeh purani baat hai.")], 40 + i)),
];

const running = "document.getAnimations().filter((a) => a.playState === 'running').length";
const inView = (id) => `(() => { const b = document.getElementById("${id}").getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth; })()`;

async function visitor(world, name, size) {
  const page = await openPage(openChrome(name));
  await page.send("Emulation.setDeviceMetricsOverride", size);
  const user = addUser(world, `${name}@example.com`);
  const motion = (value) => page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] });
  await motion("no-preference");
  const go = async (path, ready) => {
    await page.send("Page.navigate", { url: "about:blank" });
    await page.send("Page.navigate", { url: SITE + path });
    await until(path, () => page.read(ready), 15_000);
  };
  return {
    page, user, motion, go,
    home: () => go("/", "document.body?.dataset.view === 'home' && document.body.dataset.ready === 'yes'"),
    guide: () => go("/key", "document.body?.dataset.ready === 'yes'"),
    click: (id) => page.read(`document.getElementById("${id}").click()`),
    press: async (id) => { // a real click, which is what lets a page make sound
      const [x, y] = await page.read(`(() => { const b = document.getElementById("${id}").getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    },
    picture: async (title) => {
      if (!process.env.SCREENSHOTS) return;
      const { data } = await page.send("Page.captureScreenshot");
      writeFileSync(join(process.env.SCREENSHOTS, `${name}-${title}.png`), Buffer.from(data, "base64"));
    },
    /** Puts the notes in this browser, as if they had been written here. */
    fill: (id) => page.read(`(async () => {
      localStorage.setItem("syahi.welcomed", "yes");
      const open = indexedDB.open("syahi-${id}", 2);
      open.onupgradeneeded = () => { for (const name of ["letters", "sync"]) open.result.createObjectStore(name, { keyPath: "id" }); };
      await new Promise((done) => { open.onsuccess = done; });
      const saving = open.result.transaction("letters", "readwrite");
      for (const letter of ${JSON.stringify(notes)}) saving.objectStore("letters").put({ id: letter.id, letter, unsent: true });
      await new Promise((done) => { saving.oncomplete = done; });
      open.result.close();
    })()`),
  };
}

/** Scrolls through everything, checking at each stop. */
async function through(page, scroller, height, check) {
  const end = await page.read(`${scroller}.scrollHeight - innerHeight`);
  const stops = Math.ceil(end / (height * 0.35));
  for (let i = 1; i <= stops; i++) {
    await page.read(`${scroller}.scrollTo(0, ${Math.round((end * i) / stops)})`);
    await wait(220);
    await check(i);
  }
  return end;
}

async function guide(world, name, size) {
  const { page, user, motion, go, guide: open, click, press, picture } = await visitor(world, `guide-${name}`, size);
  // What the tune really plays, measured on its way out.
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `{
    const make = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () {
      const [gain, ear] = [make.call(this), this.createAnalyser()];
      gain.connect(ear);
      window.loudness = () => { const data = new Float32Array(2048); ear.getFloatTimeDomainData(data); return this.state === "running" ? Math.max(...data.map(Math.abs)) : 0; };
      return gain;
    };
  }` });
  const pressed = () => page.read("document.getElementById('music').getAttribute('aria-pressed') === 'true'");
  const openSignIn = async () => {
    await go("/signin?new", "document.getElementById('title')?.textContent === 'Make an account'");
    await wait(300);
  };
  await openSignIn();
  assert.ok(!(await pressed()) && await page.read("!window.loudness"), "silent until the reader does something");
  await press("email");
  await until("the tune", () => page.read("window.loudness?.() > 0.01"));
  assert.ok(await pressed());
  await picture("signup");
  await press("music");
  await until("silence", () => page.read("window.loudness() === 0"));
  await openSignIn();
  await press("email");
  await wait(500);
  assert.ok(!(await pressed()) && await page.read("!window.loudness"), "it remembers being turned off");
  await press("music");
  await until("the tune again", () => page.read("window.loudness?.() > 0.01"));
  step(`${name}: the tune starts with the first click, the record turns it off, and that is remembered`);

  await signInQuietly(page, SITE, user);
  await open();
  await until("a drop", () => page.read("Boolean(document.querySelector('.ink-drop'))"));
  let most = 0;
  let over = 0;
  await until("the last drop", async () => {
    const [drops, low] = await page.read(`(() => { const d = [...document.querySelectorAll(".ink-drop, .ink-splash")];
      return [d.length, Math.max(0, ...d.map((n) => n.getBoundingClientRect().bottom)) - document.querySelector("h1").getBoundingClientRect().top]; })()`);
    most = Math.max(most, drops);
    if (drops) over = Math.max(over, low);
    return !drops && await page.read("performance.now() > 13000");
  }, 25_000);
  assert.equal(most, 1, "one drop at a time");
  assert.ok(over < 3, `drops run over the heading by ${over}`);
  assert.equal(await page.read(running), 0, "nothing moves once the drops have fallen");
  step(`${name}: three drops fall from the name, one by one, and then the page is still`);

  const looks = new Set();
  const end = await through(page, "document.scrollingElement", size.height, async (i) => {
    await picture(`guide-${String(i).padStart(2, "0")}`);
    looks.add(await page.read(`["#step-1 .tape", ".door", ".teeth", ".ticket", ".plug"].map((n) => getComputedStyle(document.querySelector(n)).transform).join()`));
    assert.ok(await page.read(inView("key")) && await page.read(inView("connect")), "the box for the key is always in view");
    assert.ok(await page.read("document.documentElement.scrollWidth <= innerWidth"), "never scrolls sideways");
  });
  assert.ok(looks.size > 10, "the scenes move with the scroll");
  assert.ok(end < size.height * 9, "not endless");
  for (let i = 1; i <= 5; i++) {
    await page.read(`document.querySelector("#jumps button:nth-child(${i})").click()`);
    await until(`step ${i}`, async () => { // finished, with its words free of the scene and of the box below
      const [top, bottom] = await page.read(`(() => { const s = document.querySelector("#step-${i}"); const w = s.querySelector(".words").getBoundingClientRect(); return [w.top, w.bottom - document.querySelector(".dock").getBoundingClientRect().top]; })()`);
      return top >= 0 && bottom <= 0;
    });
  }
  await page.read(`document.getElementById("key").value = ${JSON.stringify(GOOD_KEY)}`);
  await click("connect");
  await until("the light", () => page.read("document.querySelectorAll('.steps .done').length === 5"));
  await wait(1200);
  await picture("guide-connected");
  assert.ok(!(await page.read("document.documentElement.outerHTML")).includes(GOOD_KEY));
  await motion("reduce");
  await open();
  await wait(400);
  assert.equal(await page.read("document.getAnimations().length + document.querySelectorAll('.ink-drop').length"), 0);
  step(`${name}: the key guide plays its five steps, the numbered keys reach them, and it is still when asked`);
  return page;
}

async function home(world, name, size) {
  const { page, user, motion, home: open, click, picture, fill } = await visitor(world, `home-${name}`, size);
  await fill(await signInQuietly(page, SITE, user, GOOD_KEY));
  await open();
  await wait(1700);
  await picture("home-00");
  for (const id of ["home-new", "profile", "search", "talk"]) assert.ok(await page.read(inView(id)), `${id} is in view`);
  assert.equal(await page.read("document.querySelectorAll('#letters li').length"), notes.length);
  assert.ok(await page.read(`(() => { const c = document.getElementById("shell").getBoundingClientRect(); const s = document.getElementById("search").getBoundingClientRect(); return c.left >= 0 && c.top >= s.bottom - 1; })()`), "the capsule is whole and off the search box");
  const looks = new Set();
  const end = await through(page, "document.getElementById('home')", size.height, async (i) => {
    await picture(`home-${String(i).padStart(2, "0")}`);
    looks.add(await page.read(`[".lamp", ".plane", ".beam"].map((n) => { const s = getComputedStyle(document.querySelector(n)); return s.transform + s.opacity; }).join()`));
    const wide = await page.read(`(() => { const c = document.getElementById("shell").getBoundingClientRect();
      const page = Math.max(...[...document.querySelectorAll(".row")].map((n) => n.offsetParent.offsetLeft + n.offsetWidth)); return document.documentElement.scrollWidth <= innerWidth && page <= innerWidth && c.left >= 0 && c.right <= innerWidth || JSON.stringify([document.documentElement.scrollWidth, page, c.left, c.right]); })()`);
    assert.equal(wide, true, "nothing is wider than the screen");
  });
  assert.ok(looks.size > 6, "the scenes move with the scroll");
  assert.equal(await page.read("[...document.querySelectorAll('#letters li .row')].filter((n) => n.firstChild.style.transform).length"), 0, "every note has landed");
  for (const act of ["act-lamp", "act-plane"]) {
    await page.read(`(() => { const h = document.getElementById("home"); h.scrollTo(0, document.getElementById("${act}").getBoundingClientRect().bottom + h.scrollTop - innerHeight - 2); })()`);
    await wait(400);
    const gap = await page.read(`(() => { const act = document.getElementById("${act}"); const talk = document.getElementById("talk").getBoundingClientRect().top;
      const words = [...act.querySelectorAll("h2, p")].map((n) => n.getBoundingClientRect()); const bar = document.getElementById("bar").getBoundingClientRect().bottom;
      return Math.min(words[0].top - bar, talk - Math.max(...words.map((b) => b.bottom)), words[0].top - act.querySelector(".thing").getBoundingClientRect().bottom); })()`);
    assert.ok(gap >= 0, `${act}: something covers the words by ${Math.round(-gap)} pixels`);
  }
  await page.read(`document.getElementById("home").scrollTo(0, ${end})`);
  await wait(9000);
  assert.equal(await page.read(running), 0, "nothing moves by itself");
  step(`${name}: home shows every note and its scenes play with the scroll, then rest`);

  await page.read("document.getElementById('home').scrollTo(0, 0)");
  await click("profile");
  await until("the menu", () => page.read("document.getElementById('profile-menu').matches(':popover-open')"));
  assert.match(await page.read("document.getElementById('profile-menu').innerText"), new RegExp(`^${user.email}\\s[^]*Settings[^]*Sign out`));
  await picture("home-menu");
  await page.read("document.getElementById('profile-menu').hidePopover()");
  await click("home-new");
  await until("an empty note", () => page.read("document.body.dataset.view !== 'home' && location.hash === '#write' && !document.getElementById('letter').innerText.trim()"));
  await page.send("Page.reload");
  await until("the same page", () => page.read("document.body?.dataset.ready === 'yes' && document.body.dataset.view !== 'home'"), 15_000);
  await page.read("history.back()");
  await until("home again", () => page.read("document.body.dataset.view === 'home'"));
  await page.read(`[...document.querySelectorAll("#letters button.row")].find((n) => n.innerText.includes("Exam week")).click()`);
  await until("the note", () => page.read("document.body.dataset.view !== 'home' && document.getElementById('letter').innerText.includes('Biology')"));
  await motion("reduce");
  await open();
  await wait(400);
  assert.equal(await page.read("document.getAnimations().length + document.querySelectorAll('.ink-drop').length"), 0);
  assert.ok(await page.read("getComputedStyle(document.querySelector('.beam')).opacity === '1'"), "the lamp is lit");
  await motion("no-preference");
  await open();
  await click("profile");
  await wait(2000); // let the notes reach the account
  await click("menu-out");
  await until("signing out", () => page.read("location.pathname === '/signin' || document.getElementById('unsent')?.open"));
  step(`${name}: New note, opening a note, going back, the profile menu and signing out all work`);
  return page;
}

async function speed(world) {
  const { page, user, home: openHome, guide: openGuide, fill } = await visitor(world, "speed", SIZES.phone);
  await fill(await signInQuietly(page, SITE, user, GOOD_KEY));
  await page.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  for (const [name, open, scroller, stages] of [["home", openHome, "document.getElementById('home')", "after"], ["key guide", openGuide, "document.scrollingElement", "steps"]]) {
    for (const [device, size] of Object.entries(SIZES)) {
      await page.send("Emulation.setDeviceMetricsOverride", size);
      await open();
      await until("the scenes to be drawn once", () => page.read(`document.getElementById("${stages}").dataset.ready === "yes"`), 20_000);
      await wait(1500);
      await page.read(`(() => { window.frames = []; let before = 0;
        const next = (now) => { if (before) frames.push([now - before, ${scroller}.scrollTop]); before = now; requestAnimationFrame(next); }; requestAnimationFrame(next); })()`);
      const end = await page.read(`${scroller}.scrollHeight - innerHeight`);
      for (const distance of [-end, end]) {
        await page.send("Input.synthesizeScrollGesture", { x: 150, y: 300, yDistance: distance, speed: 3000, gestureSourceType: size.mobile ? "touch" : "mouse" });
      }
      const frames = (await page.read("frames")).filter(([, y], i, list) => i && y !== list[i - 1][1]);
      const rate = (frames.length * 1000) / frames.reduce((sum, [time]) => sum + time, 0);
      const slow = frames.filter(([time]) => time > 25);
      console.log(`    ${name}, ${device}: ${rate.toFixed(1)} frames a second, ${slow.length} late, longest ${Math.max(...frames.map(([time]) => time)).toFixed(0)} ms ${slow.slice(0, 8).map(([t, y]) => `${Math.round(t)}@${Math.round(y)}`).join(" ")}`);
      assert.ok(frames.length > 60 && rate > 57, "scrolling is not smooth");
    }
  }
  step("smooth at a quarter of the speed");
  return page;
}

async function check() {
  const { world, server } = await startWithAccounts(PORT, groqModels);
  whenStuck(async () => server.output.slice(-800));
  const parts = { guide: () => Promise.all(Object.entries(SIZES).map(([name, size]) => guide(world, name, size))),
    home: () => Promise.all(Object.entries(SIZES).map(([name, size]) => home(world, name, size))) };
  const only = process.env.ONLY; // guide, home or speed
  const pages = (await Promise.all(Object.entries(parts).filter(([name]) => !only || only === name).map(([, part]) => part()))).flat();
  if (!only || only === "speed") pages.push(await speed(world)); // alone, or the others would slow it down
  for (const { problems } of pages) assert.deepEqual(problems, []);
}

await finish(check, "Home, the key guide and the tune work in Chrome.");
