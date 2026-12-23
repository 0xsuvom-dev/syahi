// The whole thing in real Chrome and the real Cloudflare runtime, with a pretend microphone and a
// pretend Groq. Needs no key. Run with: npm run check:browser
// SCREENSHOTS=folder saves pictures along the way.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { wavSeconds } from "../src/wav.js";
import { finish, folder, openChrome, openPage, presser, startServer, step, until, wait, whenStuck } from "./chrome.js";

const KEY = "gsk-browser-check-secret";
const PORT = 8799;
const SITE = `http://localhost:${PORT}`;
const SAID = "kal milte hain";
let saying = SAID;
// Pretend Groq
const heard = [];
const asked = [];
let written = 0; // writing requests
const PIECES = [
  { type: "title", text: "Exam <b>Week</b>" },
  { type: "text", text: "Kal milte hain." },
  { type: "table", columns: ["Day", "Subject"], rows: [["Monday", "Biology"]] },
  { type: "diagram", title: "", nodes: [{ id: "1", label: "Order aaya", shape: "ellipse" },
    { id: "2", label: "Payment hua kya?", shape: "diamond" }, { id: "3", label: "Khana pack karo", shape: "box" },
    { id: "4", label: "Customer ko call karo", shape: "box" }],
  edges: [{ from: "1", to: "2", label: "" }, { from: "2", to: "3", label: "yes" },
    { from: "2", to: "4", label: "no" }, { from: "4", to: "2", label: "" }] },
];
const groq = createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  assert.equal(request.headers.authorization, `Bearer ${KEY}`);
  let reply;
  if (request.url.endsWith("/transcriptions")) {
    const start = body.indexOf("RIFF");
    const size = body.readUInt32LE(start + 40) + 44;
    heard.push(Buffer.from(body.subarray(start, start + size)));
    reply = { text: saying, words: saying.split(" ").map((word, i) => ({ word, start: i * 0.3, end: (i + 1) * 0.3 })) };
  } else if (body.includes("Flowchart:")) {
    const message = JSON.parse(body).messages[1].content;
    asked.push(message);
    const add = { op: "insert_between", node: "n2", to: "n3", new_id: "new1", label: "Testing karo", shape: "box" };
    const answer = asked.length === 1 ? { operations: [], question: "Kis box se pehle?" } : { operations: [add], question: null };
    reply = { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }] };
  } else {
    written++;
    reply = { choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ pieces: PIECES }) } }] };
  }
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify(reply));
});

async function check() {
  await new Promise((resolve) => groq.listen(0, "127.0.0.1", resolve));
  const server = await startServer(PORT, ["--var", "DEVICE_LIMIT:10"],
    { GROQ_API_KEY: KEY, GROQ_URL: `http://127.0.0.1:${groq.address().port}` });

  // The pretend microphone plays the Mac's built-in voice, over and over.
  execFileSync("say", ["-o", join(folder, "mic.wav"), "--file-format=WAVE", "--data-format=LEI16@16000",
    "one two three four five six seven eight nine ten eleven twelve"]);
  const MIC = ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
    `--use-file-for-fake-audio-capture=${join(folder, "mic.wav")}`,
    "--disable-features=AudioServiceSandbox"]; // otherwise Chrome can't read that file
  let chrome = openChrome("chrome", MIC);
  let page = await openPage(chrome);
  const picture = async (name) => {
    if (!process.env.SCREENSHOTS) return;
    const { data } = await page.send("Page.captureScreenshot");
    writeFileSync(join(process.env.SCREENSHOTS, `${name}.png`), Buffer.from(data, "base64"));
  };

  const status = () => page.read("document.getElementById('status').textContent");
  const state = () => page.read("document.body.dataset.state");
  whenStuck(async () => `Page: ${await state()} "${await status()}"\nProblems: ${JSON.stringify(page.problems)}\n`
    + `Server: ${server.output.slice(-1500)}`);
  const letter = () => page.read(`[...document.querySelectorAll("#letter .ink, #letter table, #letter svg")]
    .map((n) => n.getAttribute("aria-label") ?? n.innerText).join("\\n")`);
  const typedOut = () => until("the typing to finish",
    () => page.read("!document.querySelector('.unstruck, .drawing, .block[hidden]')"), 10_000);
  const key = (type, code, name = "Alt") => page.send("Input.dispatchKeyEvent", { type, code, key: name });
  const click = (id) => page.read(`document.getElementById("${id}").click()`);
  const offline = (value) => page.send("Network.emulateNetworkConditions",
    { offline: value, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  async function holdKey(ms = 900) {
    await key("rawKeyDown", "AltRight");
    await until("listening", async () => (await state()) === "listening");
    let highest = -55; // where the needle rests
    for (const end = Date.now() + ms; Date.now() < end; await wait(40)) {
      highest = Math.max(highest, await page.read("parseFloat(document.getElementById('needle').style.transform.slice(7))"));
    }
    await key("keyUp", "AltRight");
    return highest;
  }
  const press = (...about) => presser(page)(...about);
  const typeKeys = async (text) => { for (const each of text) await press(each); };
  const ready = () => until("the page", () => page.read("document.body?.dataset.ready === 'yes'"), 10_000);

  await page.send("Page.navigate", { url: SITE });
  await until("the welcome", () => page.read("!document.getElementById('welcome')?.hidden && document.readyState === 'complete'"));
  await wait(200);
  await picture("welcome");
  await click("allow");
  await ready();
  step("first run asks for the microphone, never for a key");

  const needle = await holdKey();
  assert.ok(needle > -10, `the needle only reached ${needle} degrees`);
  await until("text", async () => (await status()).startsWith("Typed in"));
  assert.equal(await page.read("document.getElementById('needle').style.transform"), "rotate(-55deg)");
  await wait(500);
  await until("the text to be typing itself out", () => page.read("Boolean(document.querySelector('.unstruck'))"), 1_000);
  await picture("typing");
  await typedOut();
  assert.match(await letter(), /EXAM <B>WEEK<\/B>\s+Kal milte hain\.\s+DAY\s+SUBJECT\s+Monday\s+Biology\s+Flowchart\. Order aaya goes to Payment hua kya\?\. Payment hua kya\? goes to Khana pack karo if yes\./);
  assert.equal(await page.read("document.querySelectorAll('.text .voiced').length"), 3);
  await wait(1700);
  await picture("dictated");
  const seconds = wavSeconds(heard[0].buffer.slice(heard[0].byteOffset, heard[0].byteOffset + heard[0].length));
  assert.ok(seconds > 0.7 && seconds < 2.5, `recording length ${seconds}`);
  const loudest = Math.max(...new Int16Array(new Uint8Array(heard[0].subarray(44)).buffer)) / 32_767;
  assert.ok(loudest > 0.1, `recording is too quiet: ${loudest}`);
  step(`held Right Option, ${seconds.toFixed(1)} s recorded, text appeared`);

  await key("rawKeyDown", "AltRight");
  await until("listening", async () => (await state()) === "listening");
  await key("rawKeyDown", "KeyE", "é");
  await until("cancel", async () => (await status()) === "Cancelled.");
  await key("keyUp", "AltRight");
  assert.equal(heard.length, 1);
  step("another key while holding cancels, and nothing is sent");

  await offline(true);
  await holdKey();
  await until("the offline message", async () => (await status()).startsWith("No internet"));
  await click("retry");
  await wait(300);
  assert.equal(await state(), "failed");
  await offline(false);
  await click("retry");
  await until("text after retry", async () => (await status()).startsWith("Typed in"));
  assert.equal(heard.length, 2);
  step("offline: clear message, recording kept, Retry works");

  const box = await page.read(`(() => { const b = document.getElementById("talk").getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
  const mouse = (type) => page.send("Input.dispatchMouseEvent", { type, ...box, button: "left", clickCount: 1 });
  await mouse("mousePressed");
  await until("listening", async () => (await state()) === "listening");
  await wait(900);
  await mouse("mouseReleased");
  await until("text from the button", async () => (await status()).startsWith("Typed in"));
  step("the on-screen button works");

  // Talk to the diagram
  await typedOut();
  await wait(300);
  const charts = () => page.read("[...document.querySelectorAll('.diagram svg')].map((n) => n.getAttribute('aria-label'))");
  const text = (id) => page.read(`document.getElementById("${id}").textContent`);
  const chartsBefore = await charts();
  const clickChart = async () => {
    const at = await page.read(`(() => { const b = [...document.querySelectorAll(".diagram .box")].at(-1).getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  };
  await clickChart();
  assert.equal(await text("capsule-label"), "editing");
  assert.match(await status(), /^Hold and say a change, like "\S.* ke baad testing add karo"\.$/);
  await holdKey();
  await until("the question", async () => (await status()).startsWith("There's a question"));
  assert.equal(await page.read("document.querySelector('.diagram.selected .note').textContent"), "Kis box se pehle?");
  assert.deepEqual(await charts(), chartsBefore, "a question changes nothing");
  const seen = (selector) => page.read(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return r.top >= 0 && r.bottom <= document.getElementById("roll").getBoundingClientRect().bottom; })()`);
  await until("the question to be in view", () => seen(".note"));
  await wait(300);
  await picture("question");
  await holdKey();
  await until("the change", async () => (await status()).startsWith("Changed in"));
  assert.match(asked[1], /You asked:\nKis box se pehle\?/);
  assert.equal(await page.read("document.querySelectorAll('.fresh.box').length"), 1, "only the new box is sketched");
  assert.equal(await page.read("document.querySelectorAll('.fresh.arrow').length"), 2);
  await wait(120);
  await picture("changing");
  await wait(1500);
  await picture("changed");
  assert.ok(await seen(".fresh.box"), "the new box is out of view");
  const after = await charts();
  assert.equal(after.length, chartsBefore.length);
  assert.deepEqual(after.slice(0, -1), chartsBefore.slice(0, -1), "only the selected flowchart changes");
  assert.match(after.at(-1), /Payment hua kya\? goes to Testing karo if yes\..*Testing karo goes to Khana pack karo/);
  assert.equal(await page.read("document.querySelector('.note')"), null);
  await press("z", "KeyZ", 4);
  assert.deepEqual(await charts(), chartsBefore);
  assert.equal(await text("capsule-label"), "editing", "still selected after undo");
  await press("z", "KeyZ", 4 + 8);
  assert.deepEqual(await charts(), after);
  await key("rawKeyDown", "AltRight");
  await until("listening", async () => (await state()) === "listening");
  await press("Escape");
  assert.equal(await status(), "Cancelled.");
  assert.equal(await text("capsule-label"), "editing", "Esc first cancels only the recording");
  await key("keyUp", "AltRight");
  await press("Escape");
  assert.equal(await text("capsule-label"), "syahi");
  await wait(600);
  assert.equal(await page.read("document.querySelectorAll('.gone').length"), 0);
  step("talk to the diagram: question, answer, change, undo and redo, Esc");

  await holdKey();
  await until("text", async () => (await status()).startsWith("Typed in"));
  await typedOut();
  await wait(1700);
  const gap = await page.read(`document.getElementById("rod").getBoundingClientRect().top
    - [...document.querySelectorAll("#letter .block")].at(-1).getBoundingClientRect().bottom`);
  assert.ok(gap > 0 && gap < 120, `the last block is ${gap}px above the rod`);
  // Common sense: no writing request for plain English or a command
  const [requests, changesAsked] = [written, asked.length];
  const lastBlock = () => page.read("[...document.querySelectorAll('#letter .block')].at(-1).querySelector('.ink')?.textContent");
  saying = "um i think we should leave before the rain";
  await holdKey();
  await until("the plain sentence", async () => (await status()).startsWith("Typed in"));
  await until("all of it", async () => (await lastBlock()) === "I think we should leave before the rain.");
  saying = "Undo that.";
  await holdKey();
  await until("undone", async () => (await status()) === "Undone.");
  assert.notEqual(await lastBlock(), "I think we should leave before the rain.");
  await clickChart();
  saying = "Remove khana pack karo";
  await holdKey();
  await until("the change", async () => (await status()).startsWith("Changed in"));
  assert.ok(!(await charts()).at(-1).includes("Khana pack karo"));
  await press("Escape");
  assert.deepEqual([written, asked.length], [requests, changesAsked], "the AI was asked");
  saying = SAID;
  step("plain English, a spoken undo and a simple flowchart change never ask the AI");

  const blocksBefore = await page.read("document.querySelectorAll('#letter .block').length");
  await click("open-home");
  await until("the list", () => page.read("document.querySelectorAll('#letters li').length === 1"));
  await holdKey();
  await until("text on a new page", async () => (await status()).startsWith("Typed in"));
  await typedOut();
  assert.equal(await page.read("document.body.dataset.view"), "letter");
  const blocksNow = await page.read("document.querySelectorAll('#letter .block').length");
  assert.ok(blocksNow === 4 && blocksBefore > 4, `${blocksBefore} blocks, then ${blocksNow}`);
  step("talking on the list of letters starts a new page");
  await holdKey();
  await until("the limit message", async () => (await status()).startsWith("You've used today's recordings"));
  assert.equal(heard.length, 10);
  step("the daily limit is counted by the real storage and explained");

  // Typing by hand
  const full = await letter();
  await click("new");
  assert.equal(await letter(), full, "a recording waiting for Retry keeps its letter");
  await click("discard");
  await click("new");
  assert.equal(await letter(), "");
  await typeKeys("Dear June,");
  await press("Enter");
  await typeKeys("see you sooon");
  const inkText = () => page.read("[...document.querySelectorAll('#letter .ink')].map((n) => n.textContent)");
  assert.deepEqual(await inkText(), ["Dear June,", "see you sooon"]);
  await press("Backspace");
  assert.equal(await page.read("document.querySelectorAll('.struck').length"), 1);
  assert.equal(await page.read("document.getElementById('count').textContent"), "22 / 3,000");
  const COMMAND = 4;
  await press("z", "KeyZ", COMMAND);
  await press("z", "KeyZ", COMMAND);
  assert.notDeepEqual(await inkText(), ["Dear June,", "see you sooon"]);
  await press("z", "KeyZ", COMMAND + 8);
  await press("z", "KeyZ", COMMAND + 8);
  assert.equal(await page.read("document.querySelectorAll('.struck').length"), 1);
  const offBy = await page.read(`Math.abs(document.querySelector(".caret").getBoundingClientRect().left
    - new DOMMatrix(document.getElementById("capsule").style.transform).e)`);
  assert.ok(offBy < 1, `the capsule is ${offBy}px from the next letter`);
  step("typing, Enter, striking out, undo and redo");

  await press("ArrowUp");
  await press("ArrowUp");
  await picture("selected");
  assert.match(await page.read("document.getElementById('announce').textContent"), /^Selected\. Dear June,/);
  await press("Backspace");
  assert.deepEqual(await inkText(), ["see you sooon"]);
  await press("z", "KeyZ", COMMAND);
  assert.deepEqual(await inkText(), ["Dear June,", "see you sooon"]);
  step("a block can be selected, deleted and brought back");

  // A letter full to 3,000 characters
  const line = "Kal subah library mein milte hain aur notes bhi lete aana. ";
  await page.send("Input.insertText", { text: line.repeat(50).slice(0, 2_800) });
  await page.read(`(() => { window.slow = []; let last = performance.now();
    window.behind = [];
    const left = (selector) => document.querySelector(selector).getBoundingClientRect().left;
    const tick = (now) => { behind.push(Math.abs(left("#capsule") - left(".caret"))); slow.push(now - last); last = now; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    window.costs = []; let at = 0; // from before the page's own handler to after it, layout included
    addEventListener("beforeinput", () => { at = performance.now(); }, true);
    addEventListener("beforeinput", () => { document.body.offsetHeight; costs.push(performance.now() - at); });
  })()`);
  for (const each of line.repeat(3)) {
    await press(each);
    await wait(12); // about 60 letters a second or less, faster than anyone types
  }
  await picture("full");
  const [costs, frames, behind] = await page.read(`[costs, slow, behind].map((list) => { const sorted = list.toSorted((a, b) => a - b);
    return { middle: sorted[sorted.length >> 1], worst1in20: sorted[Math.floor(sorted.length * .95)], most: sorted.at(-1) }; })`);
  const show = ({ middle, worst1in20, most }) => `${middle.toFixed(1)} / ${worst1in20.toFixed(1)} / ${most.toFixed(1)} ms`;
  assert.ok(costs.middle > 0.05, "the key press was not measured");
  assert.ok(costs.worst1in20 < 8, `a key press costs ${show(costs)}`);
  assert.ok(frames.worst1in20 < 34, `frames take ${show(frames)}`);
  assert.ok(behind.middle < 15, `the capsule trails the next letter by ${behind.middle}px`);
  step(`3,000 characters: capsule ${behind.middle.toFixed(1)}px behind, key press ${show(costs)}, frame ${show(frames)} (middle / 95% / slowest)`);
  await press("Enter");
  await typeKeys("the end");

  await click("lamp");
  await wait(1900);
  await picture("lamp");
  await click("lamp");
  await click("settings");
  await wait(700);
  await picture("settings");
  await page.read("document.querySelector('dialog button').click()");
  await click("paper");
  await click("ink");
  await wait(600);

  // Close the whole browser and open it again
  const before = await inkText();
  assert.deepEqual(page.problems, []);
  await page.send("Browser.close").catch(() => {});
  await until("Chrome to close", () => chrome.exitCode !== null || chrome.signalCode !== null);
  chrome = openChrome("chrome", MIC);
  page = await openPage(chrome);
  await page.send("Page.navigate", { url: SITE });
  await ready();
  assert.deepEqual(await inkText(), before);
  assert.deepEqual(await page.read("[document.documentElement.dataset.paper, document.documentElement.dataset.ink]"), ["ivory", "blue"]);
  await wait(300);
  await picture("reopened");
  step("the letter, its paper and its ink survive closing and reopening the browser");

  // Voice ink, on a letter with known loudness and pauses
  await page.read(`(async () => {
    const said = [["Kal", .2], ["subah", .5], ["jaldi", .4, "short"], ["uthna", .1], ["hai,", 0], ["BILKUL", 1, "long"],
      ["mat", .3], ["bhoolna.", .5], ["Exam", .6, "breath"], ["hai", .2], ["yaar.", 0]];
    const words = said.map(([text, level, pauseBefore = "none"]) => ({ text, level, pauseBefore, struck: [] }));
    const letter = { schemaVersion: 1, id: "voice", createdAt: 1, updatedAt: 1, deletedAt: null, stamp: null,
      style: { paper: "cream", ink: "black", voiceInkOn: true }, blocks: [{ id: "b", type: "text", words }] };
    const open = indexedDB.open("syahi");
    await new Promise((done) => { open.onsuccess = done; });
    const saving = open.result.transaction("letters", "readwrite");
    saving.objectStore("letters").put({ id: "voice", letter, version: 0, unsent: true });
    await new Promise((done) => { saving.oncomplete = done; });
    localStorage.setItem("syahi.lastOpen", "voice");
  })()`);
  await page.send("Page.reload");
  await wait(300);
  await ready();
  await wait(300);
  await picture("voice-on");
  const look = () => page.read(`(() => {
    const words = [...document.querySelectorAll("#letter .word")];
    const opacity = (word) => { const [, a] = getComputedStyle(word.firstChild).color.match(/\\/ ([\\d.]+)/) ?? [0, 1]; return Number(a); };
    getSelection().selectAllChildren(document.querySelector("#letter .ink"));
    const copied = getSelection().toString();
    getSelection().removeAllRanges();
    const gap = (i) => words[i].getBoundingClientRect().left - words[i - 1].getBoundingClientRect().right;
    return { ink: words.map(opacity), copied, gaps: [1, 2, 5].map(gap), stroke: getComputedStyle(words[5]).webkitTextStrokeWidth,
      broke: words[8].getBoundingClientRect().top - words[7].getBoundingClientRect().top > 10 };
  })()`);
  const SENTENCE = "Kal subah jaldi uthna hai, BILKUL mat bhoolna. Exam hai yaar.";
  const voiced = await look();
  assert.equal(voiced.copied.trim(), SENTENCE);
  assert.ok(voiced.ink.every((ink, i) => ink >= 0.719 && (i === 5 || ink < voiced.ink[5] - 0.05)), voiced.ink.join());
  assert.ok(parseFloat(voiced.stroke) > 0.5);
  assert.ok(voiced.gaps[1] > voiced.gaps[0] * 2.5 && voiced.gaps[2] > voiced.gaps[0] * 5, voiced.gaps.join());
  assert.ok(voiced.broke, "a long breath starts a new line");
  await click("voice");
  await wait(200);
  await picture("voice-off");
  const even = await look();
  assert.equal(even.copied.trim(), SENTENCE);
  assert.ok(even.ink.every((ink) => ink >= 0.859) && !even.broke && even.gaps[2] < even.gaps[0] * 1.5, JSON.stringify(even));
  await click("undo");
  assert.deepEqual((await look()).gaps, voiced.gaps);
  step("voice ink: loud is darkest, pauses leave gaps, copies cleanly, switches off and back on");

  await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await wait(500);
  assert.equal(await page.read("document.documentElement.scrollWidth"), 390);
  await picture("phone");
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await typeKeys("ok");
  assert.equal(await page.read("getComputedStyle(document.getElementById('machine')).display"), "none");
  step("fits a phone, and stays still when the system asks for less motion");

  const files = ["", "js/app.js", "js/server.js", "js/session.js", "js/recorder.js", "js/page.js"];
  for (const file of files) assert.ok(!(await (await fetch(`${SITE}/${file}`)).text()).includes("gsk"));
  assert.ok(!server.output.includes(KEY), "the key is in the server's output");
  assert.ok(!server.output.toLowerCase().includes(SAID), "dictated text is in the server's output");
  step("the key and the dictated text are not in the page or the server's output");

  assert.deepEqual(page.problems, []);
  page.close();
}

await finish(check, "Everything works in Chrome.", () => groq.close());
