// Letters and saving in real Chrome: the list, bin, stamps, copying, every kind of file, clean view,
// and a backup carried from one browser to another. Needs no key. Run with: npm run check:letters
// SCREENSHOTS=folder saves pictures and the saved files along the way.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as L from "../../web/js/core/letter.js";
import { addUser, groqModels } from "./pretend.js";
import { finish, folder, openChrome, openPage, presser, signInQuietly, startWithAccounts, step, until, wait, whenStuck } from "./chrome.js";

const PORT = 8798;
const SITE = `http://localhost:${PORT}`;
const shots = process.env.SCREENSHOTS;
const downloads = join(folder, "downloads");
mkdirSync(downloads);

const spoken = (text) => ({ type: "text", text, words: text.split(" ").map((word, i) => ({ text: word,
  level: word === "BILKUL" ? 1 : ((i * 7) % 10) / 14, pauseBefore: i && i % 9 === 0 ? ["short", "long", "breath"][(i / 9) % 3] : "none" })) });
const CHART = { type: "diagram", title: "Order ka plan", nodes: [{ id: "1", label: "Order aaya", shape: "ellipse" },
  { id: "2", label: "Payment hua kya?", shape: "diamond" }, { id: "3", label: "Khana pack karo", shape: "box" },
  { id: "4", label: "Customer ko call karo", shape: "box" }],
edges: [{ from: "1", to: "2", label: "" }, { from: "2", to: "3", label: "yes" }, { from: "2", to: "4", label: "no" }, { from: "4", to: "2", label: "" }] };
const TABLE = { type: "table", columns: ["Day", "Subject", "Owner"], rows: [["Monday", "Biology", "Asha"], ["Tuesday", "Physics numericals", "Ravi"], ["Friday", "Maths", "Both"]] };
const SAYING = "Kal subah jaldi uthna hai, BILKUL mat bhoolna. Library mein milte hain aur notes bhi lete aana, phir chai peete hain.";

const make = (pieces, change = {}) => ({ ...L.addPieces(L.createLetter(), pieces), ...change });
const exam = L.setStamp(L.strikeLast(L.typeText(make([{ type: "title", text: "Exam week" }, spoken(SAYING), TABLE, CHART]), "\nsee you sooon")), "postmark");
const long = make([{ type: "title", text: "Long one" }, ...Array.from({ length: 18 }, () => spoken(SAYING)), TABLE, CHART], { updatedAt: Date.now() - 1000 });
const old = make([spoken("Purani baat hai yaar")], { updatedAt: Date.now() - 70 * 86_400_000 });
const binned = make([spoken("Phenk diya")], { deletedAt: Date.now() - 86_400_000 });
const expired = make([spoken("Bahut purana kachra")], { deletedAt: Date.now() - 31 * 86_400_000 });

async function check() {
  const { world } = await startWithAccounts(PORT, groqModels);

  async function open(profile, seed) {
    const user = addUser(world, `${profile}@example.com`);
    const chrome = openChrome(profile);
    const page = await openPage(chrome);
    await page.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
    await page.send("Browser.grantPermissions", { origin: SITE, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
    await signInQuietly(page, SITE, user);
    // Letters as milestone 3 stored them, so this also checks that old ones are carried over.
    await page.read(`(async () => {
      const open = indexedDB.open("syahi", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("letters", { keyPath: "id" });
      await new Promise((done) => { open.onsuccess = done; });
      const saving = open.result.transaction("letters", "readwrite");
      for (const letter of ${JSON.stringify(seed)}) saving.objectStore("letters").put(letter);
      await new Promise((done) => { saving.oncomplete = done; });
      open.result.close();
      localStorage.setItem("syahi.welcomed", "yes");
      ${seed.length ? `localStorage.setItem("syahi.lastOpen", "${seed[0].id}");` : ""}
    })()`);
    await page.send("Page.navigate", { url: `${SITE}/#write` });
    await until("the page", () => page.read("document.body?.dataset.ready === 'yes'"), 10_000);
    const click = (id) => page.read(`document.getElementById("${id}").click()`);
    if (seed.length) { // they were written before syncing, so it asks
      await until("the question", () => page.read("document.getElementById('moving').open"));
      assert.match(await page.read("document.getElementById('moving-count').textContent"), /^5 notes/);
      if (shots) writeFileSync(join(shots, "moving.png"), Buffer.from((await page.send("Page.captureScreenshot")).data, "base64"));
      await page.read("document.querySelector('#moving [value=\"\"]').click()");
    }
    return {
      user, page, click, press: presser(page),
      status: () => page.read("document.getElementById('status').textContent"),
      rows: () => page.read("[...document.querySelectorAll('#letters .row-name')].map((n) => n.textContent)"),
      clickText: (text) => page.read(`[...document.querySelectorAll("button")].find((b) => b.checkVisibility() && b.textContent.trim().startsWith(${JSON.stringify(text)})).click()`),
      async keep(value) {
        await click("keep");
        await page.read(`document.querySelector('#keeping button[value="${value}"]').click()`);
      },
      async picture(name) {
        if (!shots) return;
        await wait(350);
        const { data } = await page.send("Page.captureScreenshot");
        writeFileSync(join(shots, `${name}.png`), Buffer.from(data, "base64"));
      },
    };
  }
  const file = async (name) => {
    await until(`${name} to download`, () => existsSync(join(downloads, name)), 15_000);
    if (shots) copyFileSync(join(downloads, name), join(shots, name));
    return readFileSync(join(downloads, name));
  };
  const size = (png) => [png.readUInt32BE(16), png.readUInt32BE(20)];

  const [one, two] = await Promise.all([open("one", [exam, long, old, binned, expired]), open("two", [])]);
  const { page } = one;
  whenStuck(async () => `Pages: "${await one.status()}" "${await two.status()}"\nProblems: ${JSON.stringify([page.problems, two.page.problems])}\nDownloads: ${readdirSync(downloads)}`);
  const words = () => page.read("[...document.querySelectorAll('#letter .ink')].map((n) => n.textContent).join(' ')");
  const store = (at) => at.page.read(`(async () => { const open = indexedDB.open("syahi-${at.user.id}"); await new Promise((done) => { open.onsuccess = done; });
    const all = open.result.transaction("letters").objectStore("letters").getAll(); await new Promise((done) => { all.onsuccess = done; });
    open.result.close(); return all.result.filter((each) => !each.erased); })()`);

  // The list
  assert.match(await words(), /^Exam week Kal subah/);
  await one.picture("letter-stamped");
  await one.click("open-home");
  await until("the list", async () => (await one.rows()).length === 3);
  assert.deepEqual(await one.rows(), ["Exam week", "Long one", "Purani baat hai yaar"]);
  assert.equal(await page.read("document.querySelectorAll('#letters h2').length"), 2);
  assert.equal(await page.read("document.querySelectorAll('#letters li .stamp').length"), 1, "the stamp shows on the stamped letter only");
  assert.equal(await page.read("document.title"), "Your notes - Syahi");
  await one.picture("home");
  const records = await store(one);
  assert.equal(records.length, 4, "a letter over 30 days in the bin is erased");
  assert.ok(records.every((r) => r.ask && r.unsent && r.letter.id === r.id));
  const search = (text) => page.read(`(() => { const s = document.getElementById("search"); s.value = ${JSON.stringify(text)}; s.dispatchEvent(new Event("input")); })()`);
  await search("PURANI yaar");
  assert.deepEqual(await one.rows(), ["Purani baat hai yaar"]);
  await search("nothing like this");
  assert.equal(await page.read("document.querySelector('.empty').textContent"), "No notes match.");
  await search("");
  await page.read("document.getElementById('search').focus()");
  for (const key of "bio") await one.press(key);
  assert.deepEqual(await one.rows(), ["Exam week", "Long one"], "typing goes into the search line, not the letter");
  await search("");
  step("letters are listed by month and searched, and letters from the last version are carried over");

  // Opening, going back, deleting, putting back
  await one.clickText("Purani");
  await until("the letter", async () => (await words()) === "Purani baat hai yaar");
  assert.equal(await page.read("document.getElementById('undo').disabled"), true, "undo stays within a letter");
  for (const key of "!!") await one.press(key);
  await page.read("history.back()");
  await until("the list again", () => page.read("document.body.dataset.view === 'home'"));
  await until("the newest first", async () => (await one.rows())[0] === "Purani baat hai yaar!!");
  await page.read("document.querySelector('#letters li .small-button').click()"); // the open letter
  await until("the bin", async () => (await one.status()).startsWith("In the bin"));
  assert.equal((await one.rows()).length, 2);
  assert.equal(await page.read("document.getElementById('bin').textContent"), "Bin (2)");
  await one.click("bin");
  await one.picture("bin");
  assert.equal((await one.rows()).length, 2);
  await one.clickText("Put back");
  await until("it back", async () => (await one.status()).startsWith("Back in"));
  await one.clickText("Delete for ever");
  assert.equal((await one.rows()).length, 1, "asks once more");
  await one.clickText("Really delete?");
  await until("it gone", async () => (await one.status()) === "Deleted for ever.");
  assert.equal(await page.read("document.querySelector('.empty').textContent"), "The bin is empty.");
  assert.equal((await store(one)).length, 3);
  await one.click("bin");
  step("open, Back, delete, put back and delete for ever");

  // Another tab
  const other = await page.read(`new Promise((done) => { const id = ${JSON.stringify(long.id)};
    navigator.locks.request("syahi." + id, () => { done(true); return new Promise((free) => { window.free = free; }); }); })`);
  assert.ok(other);
  await one.clickText("Long one");
  await until("the message", async () => (await one.status()) === "That note is open in another tab.");
  await page.read("window.free()");

  // Stamps
  await one.clickText("Exam week");
  await until("the letter", async () => (await words()).startsWith("Exam week"));
  const stamp = () => page.read("document.querySelector('#stamp svg')?.getAttribute('aria-label') ?? null");
  assert.match(await stamp(), /^Postmark, \d+ [A-Z]{3} \d{4}$/);
  await one.click("stamp-it");
  assert.match(await stamp(), /^Received, /);
  await one.picture("stamp-received");
  await one.click("stamp-it");
  assert.equal(await stamp(), "Wax seal");
  await one.picture("stamp-seal");
  await one.click("stamp-it");
  assert.equal(await stamp(), null);
  for (let i = 0; i < 3; i++) await one.click("undo");
  assert.match(await stamp(), /^Postmark/);
  step("three stamps, none, and undo");

  // Copy and text file
  await one.keep("copy");
  await until("copied", async () => (await one.status()) === "Copied.");
  const copied = await page.read("navigator.clipboard.readText()");
  assert.match(copied, /^Exam week\n\nKal subah jaldi uthna hai, BILKUL mat[^\n]*\n\n\| Day \| Subject \| Owner \|\n\| --- \| --- \| --- \|\n\| Monday /);
  assert.match(copied, /\nPayment hua kya\? → Khana pack karo \(yes\)\n[^]*\n\nsee you sooo$/);
  await one.keep("text");
  assert.match((await file("exam-week.md")).toString(), /^# Exam week\n/);
  step("copies clean text, and saves it as a file");

  // The saved copy has the same lines as the page
  const lineEnds = (selector) => page.read(`(() => { const ends = []; let last = null;
    for (const word of document.querySelectorAll(${JSON.stringify(selector)})) { if (!word.textContent) continue; const { top } = word.getBoundingClientRect();
      if (last !== null && Math.abs(top - last) > 12) ends.push(word.textContent); last = top; } return ends; })()`);
  const onPage = await lineEnds("#letter .word");
  await page.read("dispatchEvent(new Event('beforeprint'))");
  assert.deepEqual(await lineEnds("#copies .word"), onPage);
  assert.equal(await page.read("document.title"), "exam-week", "the PDF's name");
  await page.read("dispatchEvent(new Event('afterprint'))");
  assert.equal(await page.read("document.getElementById('copies').childElementCount"), 0);

  // Pictures
  await one.keep("picture");
  const [wide, tall] = size(await file("exam-week.png"));
  assert.ok(wide === 1600 && tall > 1600 && tall < 4000, `${wide} × ${tall}`);
  await one.keep("story");
  await until("the message", async () => /^Saved .*(pictures|story)/.test(await one.status()), 15_000);
  const stories = readdirSync(downloads).filter((name) => name.startsWith("exam-week-story"));
  for (const name of stories) assert.deepEqual(size(await file(name)), [1080, 1920]);

  await one.click("open-home");
  await until("the list", async () => (await one.rows()).length === 3);
  await one.clickText("Long one");
  await until("the letter", async () => (await words()).startsWith("Long one"));
  await one.keep("story");
  await until("the pictures", async () => /^Saved \d+ pictures/.test(await one.status()), 20_000);
  const count = Number((await one.status()).match(/\d+/)[0]);
  assert.ok(count >= 4, `${count} pictures`);
  for (let i = 1; i <= count; i++) assert.deepEqual(size(await file(`long-one-story-${i}.png`)), [1080, 1920]);
  await one.keep("picture");
  const [longWide, longTall] = size(await file("long-one.png"));
  assert.ok(longWide * longTall <= 16_100_000, "small enough for an iPhone");
  step(`saves a picture, and a long letter as ${count} numbered story pictures`);

  // PDF, by the browser's own print code
  const { data } = await page.send("Page.printToPDF", { preferCSSPageSize: true, printBackground: false });
  const pdf = Buffer.from(data, "base64");
  if (shots) writeFileSync(join(shots, "long-one.pdf"), pdf);
  // Look at the first page itself: paper from edge to edge, and no dark boxes behind the words.
  writeFileSync(join(folder, "page.pdf"), pdf);
  execFileSync("sips", ["-s", "format", "bmp", join(folder, "page.pdf"), "--out", join(folder, "page.bmp")], { stdio: "ignore" });
  const bmp = readFileSync(join(folder, "page.bmp"));
  const [start, across, down, bytes] = [bmp.readUInt32LE(10), bmp.readInt32LE(18), Math.abs(bmp.readInt32LE(22)), bmp.readUInt16LE(28) / 8];
  const light = (x, y) => bmp[start + y * (Math.ceil((across * bytes) / 4) * 4) + x * bytes + 1];
  for (let y = 5; y < down; y += 40) assert.ok(light(3, y) > 190 && light(across - 3, y) > 190, "the paper doesn't reach the edge");
  let dark = 0;
  for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) if (light(x, y) < 150) dark++;
  assert.ok(dark > 500 && dark < across * down * 0.08, `${dark} dark points of ${across * down}`);
  const pages = Number(pdf.toString("latin1").match(/\/Type\s*\/Pages[^]*?\/Count (\d+)/)?.[1] ?? pdf.toString("latin1").match(/\/Count (\d+)/)[1]);
  await page.read("dispatchEvent(new Event('beforeprint'))");
  const print = await page.read(`(() => { const pages = [...document.querySelectorAll(".print-page")];
    const shown = pages.map((page) => [...page.querySelectorAll(".word, tr, .diagram")].filter((n) => getComputedStyle(n).visibility === "visible"));
    const cut = shown.flatMap((nodes, i) => { const box = pages[i].getBoundingClientRect();
      return nodes.filter((n) => { const r = n.getBoundingClientRect(); return r.top < box.top + 60 || r.bottom > box.bottom - 40; }); });
    return { pages: pages.length, shown: shown.flat().length, all: document.querySelectorAll("#letter .word, #letter tr, #letter .diagram").length, cut: cut.length }; })()`);
  await page.read("dispatchEvent(new Event('afterprint'))");
  assert.equal(pages, print.pages, "no empty or extra pages");
  assert.ok(pages >= 3);
  assert.equal(print.shown, print.all, "every line, row and flowchart is on exactly one page");
  assert.equal(print.cut, 0);
  step(`a ${pages}-page PDF (${(pdf.length / 1e6).toFixed(1)} MB) with nothing cut in half or missing`);

  // Clean view
  await one.keep("clean");
  await until("clean view", () => page.read("document.body.dataset.view === 'clean'"));
  const controls = () => page.read("[...document.querySelectorAll('button, #count, #status, #toolbar, input')].filter((n) => n.checkVisibility({ visibilityProperty: true })).length");
  assert.equal(await controls(), 0);
  await one.picture("clean");
  const before = await words();
  await one.press("x");
  assert.equal(await words(), before);
  await one.press("Escape");
  assert.ok(await controls() > 8);
  await one.keep("clean");
  await until("clean view", () => page.read("document.body.dataset.view === 'clean'"));
  for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x: 640, y: 300, button: "left", clickCount: 1 });
  assert.equal(await page.read("document.body.dataset.view"), "letter");
  step("clean view shows no controls, and Esc or a tap brings them back");

  // A backup, carried to the other browser
  await one.click("open-home");
  await until("the list", async () => (await one.rows()).length === 3);
  await one.click("backup");
  await until("the backup", async () => (await one.status()).startsWith("Saved a backup of 3"));
  const name = readdirSync(downloads).find((each) => each.startsWith("syahi-backup-"));
  await file(name);
  await two.click("open-home");
  await until("the empty list", () => two.page.read("document.querySelector('.empty')?.textContent.startsWith('No notes yet')"));
  await two.picture("home-empty");
  const restore = async (path) => {
    await two.page.send("Page.setInterceptFileChooserDialog", { enabled: true });
    const { result } = await two.page.send("Runtime.evaluate", { expression: "document.getElementById('restore').click(); document.getElementById('backup-file')", userGesture: true });
    await wait(200);
    await two.page.send("DOM.setFileInputFiles", { files: [path], objectId: result.objectId });
  };
  writeFileSync(join(folder, "wrong.json"), "{}");
  await restore(join(folder, "wrong.json"));
  await until("a refusal", async () => (await two.status()) === "That file isn't a Syahi backup.");
  await restore(join(downloads, name));
  await until("the letters", async () => (await two.status()) === "Restored 3 notes.");
  const same = (records) => records.map((record) => record.letter);
  assert.deepEqual(same(await store(two)), same(await store(one)));
  await restore(join(downloads, name));
  await until("nothing new", async () => (await two.status()) === "Everything in that backup is already here.");
  await two.clickText("Exam week");
  await until("the letter", () => two.page.read("Boolean(document.querySelector('#stamp svg'))"));
  step("a backup from one browser restores in another, exactly");

  // On a phone
  await two.page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await two.picture("phone-letter");
  await two.click("keep");
  await two.picture("phone-keep");
  await two.page.read("document.querySelector('#keeping .close').click()");
  await two.click("open-home");
  await two.picture("phone-home");
  assert.equal(await two.page.read("document.documentElement.scrollWidth"), 390);
  step("the list and the saving window fit a phone");

  // Saving the old letters to the account, after all
  await one.click("open-home");
  await until("the button", () => page.read("document.getElementById('move-letters').checkVisibility()"));
  await one.click("move-letters");
  await until("all of them", async () => (await page.read("document.getElementById('kept-words').textContent")) === "Saved to your account.");
  assert.equal(world.letters.filter((row) => row.user_id === one.user.id && !row.erased).length, 3);
  step("letters from before syncing reach the account only after a yes");

  // An account's letters as milestone 8 stored them
  const early = await signInQuietly(two.page, SITE, addUser(world, "early@example.com"));
  await two.page.read(`(async () => { const open = indexedDB.open("syahi-${early}", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("letters", { keyPath: "id" });
    await new Promise((done) => { open.onsuccess = done; });
    const saving = open.result.transaction("letters", "readwrite");
    saving.objectStore("letters").put(${JSON.stringify({ id: exam.id, letter: exam, version: 0, unsent: true })});
    await new Promise((done) => { saving.oncomplete = done; }); open.result.close();
    localStorage.setItem("syahi.lastOpen.${early}", "${exam.id}"); })()`);
  await two.page.send("Page.navigate", { url: `${SITE}/#write` });
  await until("the question", () => two.page.read("Boolean(document.getElementById('moving')?.open)"), 10_000);
  assert.match(await two.page.read("document.getElementById('letter').innerText"), /Kal/);
  assert.equal(world.letters.filter((row) => row.user_id === early).length, 0);
  await two.page.read("document.querySelector('#moving [value=yes]').click()");
  await until("it in the account", () => world.letters.some((row) => row.user_id === early));
  step("letters from the version before are kept, and sent after a yes");

  // Letters from before there were accounts go to one account only, even if the browser won't delete the old copy
  await two.page.send("Page.navigate", { url: `${SITE}/icon.svg` });
  await until("the site", () => two.page.read("location.pathname === '/icon.svg'"));
  await two.page.read(`(async () => { const open = indexedDB.open("syahi", 2);
    open.onupgradeneeded = () => open.result.createObjectStore("letters", { keyPath: "id" });
    await new Promise((done) => { open.onsuccess = done; });
    const saving = open.result.transaction("letters", "readwrite");
    saving.objectStore("letters").put(${JSON.stringify({ id: old.id, letter: old, version: 0, unsent: true })});
    await new Promise((done) => { saving.oncomplete = done; }); open.result.close(); })()`);
  const { identifier } = await two.page.send("Page.addScriptToEvaluateOnNewDocument", { source: "IDBFactory.prototype.deleteDatabase = () => ({});" });
  const names = async (email) => {
    const id = await signInQuietly(two.page, SITE, world.users.get(email) ?? addUser(world, email));
    await two.page.send("Page.navigate", { url: `${SITE}/#write` });
    await until("the page", () => two.page.read("document.body?.dataset.ready === 'yes'"), 10_000);
    return two.page.read(`(async () => { const open = indexedDB.open("syahi-${id}"); await new Promise((done) => { open.onsuccess = done; });
      const all = open.result.transaction("letters").objectStore("letters").getAllKeys(); await new Promise((done) => { all.onsuccess = done; });
      open.result.close(); return all.result; })()`);
  };
  assert.deepEqual(await names("ravi@example.com"), [old.id]);
  assert.deepEqual(await names("meera@example.com"), []);
  assert.match(await two.page.read("document.getElementById('letter').innerText"), /Just an example/);
  await two.picture("phone-example");
  await two.page.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  step("letters from before accounts go to one account only, and the next one sees the example");

  assert.deepEqual([page.problems, two.page.problems], [[], []]);
}

await finish(check, "Letters and saving work in Chrome.");
