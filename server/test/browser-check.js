// The whole thing in real Chrome and the real Cloudflare runtime, with a pretend microphone and a
// pretend Groq. Needs no key. Run with: npm run check:browser

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { wavSeconds } from "../src/wav.js";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const KEY = "gsk-browser-check-secret";
const PORT = 8799;
const SITE = `http://localhost:${PORT}`;
const SAID = "kal milte hain";
const folder = mkdtempSync(join(tmpdir(), "syahi-check-"));
const processes = [];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let describe = async () => "";

async function until(what, check, limit = 5_000) {
  for (const end = Date.now() + limit; Date.now() < end; await wait(50)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`Timed out waiting for ${what}. ${await describe()}`);
}

// Pretend Groq
const heard = [];
const PIECES = [
  { type: "title", text: "Exam <b>Week</b>" },
  { type: "text", text: "Kal milte hain." },
  { type: "table", columns: ["Day", "Subject"], rows: [["Monday", "Biology"]] },
  { type: "diagram", title: "", nodes: [{ id: "1", label: "Idea", shape: "ellipse" },
    { id: "2", label: "Ship", shape: "box" }], edges: [{ from: "1", to: "2", label: "yes" }] },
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
    reply = { text: SAID, words: [] };
  } else {
    reply = { choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ pieces: PIECES }) } }] };
  }
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify(reply));
});

function run(command, args, options) {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], detached: true, ...options });
  processes.push(child);
  child.output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => { child.output += data; });
  return child;
}

/** A very small client for Chrome's DevTools protocol. */
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const waiting = new Map();
  const problems = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message);
    if (message.method === "Runtime.exceptionThrown") problems.push(message.params.exceptionDetails);
    if (message.method === "Log.entryAdded" && message.params.entry.source === "security") {
      problems.push(message.params.entry.text);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    waiting.set(++id, ({ error, result }) => (error ? reject(new Error(error.message)) : resolve(result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
  const read = async (expression) => (await send("Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise: true })).result.value;
  return { send, read, problems, close: () => socket.close() };
}

async function check() {
  await new Promise((resolve) => groq.listen(0, "127.0.0.1", resolve));
  const server = run("npx", ["wrangler", "dev", "--port", String(PORT), "--persist-to", join(folder, "state"),
    "--var", "DEVICE_LIMIT:4"], {
    env: { ...process.env, CLOUDFLARE_INCLUDE_PROCESS_ENV: "true", GROQ_API_KEY: KEY,
      GROQ_URL: `http://127.0.0.1:${groq.address().port}` },
  });
  await until("the server", () => fetch(SITE).then((r) => r.ok, () => false), 30_000)
    .catch((error) => { throw new Error(`${error.message}\n${server.output}`); });

  // The pretend microphone plays the Mac's built-in voice, over and over.
  execFileSync("say", ["-o", join(folder, "mic.wav"), "--file-format=WAVE", "--data-format=LEI16@16000",
    "one two three four five six seven eight nine ten eleven twelve"]);
  const chrome = run(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${join(folder, "chrome")}`,
    "--no-first-run", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
    `--use-file-for-fake-audio-capture=${join(folder, "mic.wav")}`,
    "--disable-features=AudioServiceSandbox", // otherwise Chrome can't read that file
    "--window-size=900,900", "about:blank"]);
  const port = await until("Chrome", () => chrome.output.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/)?.[1], 15_000);
  const [tab] = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page");
  const page = await connect(tab.webSocketDebuggerUrl);
  for (const area of ["Runtime", "Log", "Page", "Network"]) await page.send(`${area}.enable`);

  const status = () => page.read("document.getElementById('status').textContent");
  const state = () => page.read("document.body.dataset.state");
  describe = async () => `Page: ${await state()} "${await status()}"\nProblems: ${JSON.stringify(page.problems)}\n`
    + `Server: ${server.output.slice(-1500)}`;
  const letter = () => page.read("document.getElementById('letter').innerText");
  const key = (type, code, name = "Alt") => page.send("Input.dispatchKeyEvent", { type, code, key: name });
  const click = (id) => page.read(`document.getElementById("${id}").click()`);
  const offline = (value) => page.send("Network.emulateNetworkConditions",
    { offline: value, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  async function holdKey(ms = 900) {
    await key("rawKeyDown", "AltRight");
    await until("listening", async () => (await state()) === "listening");
    await wait(ms);
    await key("keyUp", "AltRight");
  }
  const step = (name) => console.log(`ok  ${name}`);

  await page.send("Page.navigate", { url: SITE });
  await until("the welcome", () => page.read("!document.getElementById('welcome')?.hidden && document.readyState === 'complete'"));
  await click("allow");
  await until("the desk", () => page.read("!document.getElementById('desk').hidden"));
  step("first run asks for the microphone, never for a key");

  await holdKey();
  await until("text", async () => (await status()).startsWith("Typed in"));
  assert.match(await letter(), /Exam <b>Week<\/b>\s+Kal milte hain\.\s+Day\s+Subject\s+Monday\s+Biology\s+Idea → \(yes\) Ship/);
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

  await holdKey();
  await until("text", async () => (await status()).startsWith("Typed in"));
  assert.ok(await page.read(`document.getElementById("letter").lastElementChild.getBoundingClientRect().bottom
    <= document.querySelector("footer").getBoundingClientRect().top`), "new text is behind the bottom bar");
  await holdKey();
  await until("the limit message", async () => (await status()).startsWith("You've used today's recordings"));
  assert.equal(heard.length, 4);
  step("the daily limit is counted by the real storage and explained");

  if (process.env.SCREENSHOT) {
    const { data } = await page.send("Page.captureScreenshot");
    writeFileSync(process.env.SCREENSHOT, Buffer.from(data, "base64"));
  }
  const files = ["", "js/app.js", "js/server.js", "js/session.js", "js/recorder.js"];
  for (const file of files) assert.ok(!(await (await fetch(`${SITE}/${file}`)).text()).includes("gsk"));
  assert.ok(!server.output.includes(KEY), "the key is in the server's output");
  assert.ok(!server.output.toLowerCase().includes(SAID), "dictated text is in the server's output");
  step("the key and the dictated text are not in the page or the server's output");

  assert.deepEqual(page.problems, []);
  page.close();
}

let failed = !existsSync(CHROME);
if (failed) console.error(`Chrome not found at ${CHROME}. Set CHROME to its location.`);
else {
  try {
    await check();
    console.log("\nEverything works in Chrome.");
  } catch (error) {
    failed = true;
    console.error(error);
  }
}
for (const child of processes) {
  try { process.kill(-child.pid); } catch { /* already gone */ }
}
groq.close();
await wait(500);
rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
process.exit(failed ? 1 : 0);
