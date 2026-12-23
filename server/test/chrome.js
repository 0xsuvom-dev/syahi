// What the browser checks share: a real server, a real Chrome and a very small client for it.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createSupabase, listen, SECRET } from "./pretend.js";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const folder = mkdtempSync(join(tmpdir(), "syahi-check-"));
const processes = [];
const closing = [];
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const step = (name) => console.log(`ok  ${name}`);

let describe = async () => "";
/** What to say about the page when something never happens. */
export const whenStuck = (action) => { describe = action; };

export async function until(what, check, limit = 5_000) {
  for (const end = Date.now() + limit; Date.now() < end; await wait(50)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`Timed out waiting for ${what}. ${await describe()}`);
}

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

/** The site in the real Cloudflare runtime, with its own empty storage. */
export async function startServer(port, args = [], env = {}) {
  const server = run("npx", ["wrangler", "dev", "--port", String(port), "--inspector-port", String(port + 1000), "--persist-to", join(folder, "state"), ...args],
    { env: { ...process.env, CLOUDFLARE_INCLUDE_PROCESS_ENV: "true", ...env } });
  await until("the server", () => fetch(`http://localhost:${port}`).then((r) => r.ok, () => false), 30_000)
    .catch((error) => { throw new Error(`${error.message}\n${server.output}`); });
  return server;
}

/** The site with a pretend Supabase behind it. */
export async function startWithAccounts(port, groq, args = []) {
  const world = createSupabase();
  const [accounts, ai] = await Promise.all([listen(world.answer), listen(groq)]);
  closing.push(accounts, ai);
  const env = { SUPABASE_URL: accounts.url, SUPABASE_SECRET_KEY: SECRET, KEY_SECRET: randomBytes(32).toString("base64"), LETTER_SECRET: randomBytes(32).toString("base64"), GROQ_URL: ai.url };
  return { world, env, server: await startServer(port, args, env) };
}

/** Sign in without the screens, from any page of the site. Returns the account's ID. */
export async function signInQuietly(page, site, { email, password }, key) {
  await page.send("Page.navigate", { url: `${site}/icon.svg` });
  await until("the site", () => page.read("location.pathname === '/icon.svg'"));
  return page.read(`(async () => {
    const send = async (method, path, body) => (await fetch(path, { method, body: JSON.stringify(body) })).json();
    const { id } = await send("POST", "/auth/signin", ${JSON.stringify({ email, password })});
    ${key ? `await send("PUT", "/api/key", ${JSON.stringify({ key })});` : ""}
    return id;
  })()`);
}

/** A pretend microphone that plays the Mac's built-in voice, over and over. */
export function pretendMicrophone() {
  const file = join(folder, "mic.wav");
  execFileSync("say", ["-o", file, "--file-format=WAVE", "--data-format=LEI16@16000",
    "one two three four five six seven eight nine ten eleven twelve"]);
  return ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${file}`,
    "--disable-features=AudioServiceSandbox"]; // otherwise Chrome can't read that file
}

/** Each `profile` is a separate browser, with its own storage. */
export const openChrome = (profile, args = []) => run(CHROME, ["--headless=new", "--remote-debugging-port=0",
  `--user-data-dir=${join(folder, profile)}`, "--no-first-run", "--window-size=1280,860", ...args, "about:blank"]);

export async function openPage(chrome) {
  const port = await until("Chrome", () => chrome.output.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/)?.[1], 15_000);
  const [tab] = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page");
  const page = await connect(tab.webSocketDebuggerUrl);
  for (const area of ["Runtime", "Log", "Page", "Network"]) await page.send(`${area}.enable`);
  return page;
}

export const presser = (page) => async (name, code = name, modifiers = 0) => {
  const text = modifiers ? undefined : name === "Enter" ? "\r" : name.length === 1 ? name : undefined;
  const virtual = { Backspace: 8, Enter: 13, Escape: 27, ArrowUp: 38, ",": 188, ".": 190 }[name] ?? name.toUpperCase().charCodeAt(0);
  const about = { key: name, code, modifiers, windowsVirtualKeyCode: virtual };
  await page.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", text, ...about });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...about });
};

/** Runs the check, reports, and cleans up whatever happened. */
export async function finish(check, message) {
  let failed = !existsSync(CHROME);
  if (failed) console.error(`Chrome not found at ${CHROME}. Set CHROME to its location.`);
  else {
    try {
      await check();
      console.log(`\n${message}`);
    } catch (error) {
      failed = true;
      console.error(error);
    }
  }
  for (const child of processes) {
    try { process.kill(-child.pid); } catch { /* already gone */ }
  }
  for (const each of closing) each.close();
  await wait(500);
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  process.exit(failed ? 1 : 0);
}
