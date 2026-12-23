// A new user's whole first visit in real Chrome, then two accounts in one browser, expired sessions,
// a refused key and deleting an account. Needs no key and no Supabase. Run with: npm run check:accounts
// SCREENSHOTS=folder saves pictures along the way.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { finish, folder, openChrome, openPage, presser, pretendMicrophone, startWithAccounts, step, until, wait, whenStuck } from "./chrome.js";
import { GOOD_KEY, groqModels, LIMITED_KEY, SECRET } from "./pretend.js";

const PORT = 8797;
const SITE = `http://localhost:${PORT}`;
const [ASHA, RAVI] = ["asha@example.com", "ravi@example.com"];
const PASSWORD = "chai and samosa at five";
const NEW_PASSWORD = "monsoon walks by the lake";
const RAVI_KEY = "gsk_raviKeyForTestsOnly0123456789abcwxyz";
const SAYING = "I think we should leave before the rain.";

let refusing = false; // Groq has stopped accepting keys
const usedKeys = [];
async function groq(request) {
  const key = request.headers.get("Authorization").replace("Bearer ", "");
  if (new URL(request.url).pathname === "/models") {
    return groqModels(key === RAVI_KEY ? new Request(request.url, { headers: { Authorization: `Bearer ${GOOD_KEY}` } }) : request);
  }
  await request.arrayBuffer();
  usedKeys.push(key);
  if (refusing) return Response.json({ error: { message: `Invalid API Key ${key}` } }, { status: 401 });
  return Response.json({ text: SAYING, words: SAYING.split(" ").map((word, i) => ({ word, start: i * 0.1, end: i * 0.1 + 0.1 })) });
}

async function check() {
  const { world, env, server } = await startWithAccounts(PORT, groq);
  const chrome = openChrome("chrome", pretendMicrophone());
  const page = await openPage(chrome);
  await page.send("Browser.grantPermissions", { origin: SITE, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite", "audioCapture"] });

  const replies = []; // everything the server says to the page, headers included
  const picture = async (name) => {
    if (!process.env.SCREENSHOTS) return;
    await wait(350);
    const { data } = await page.send("Page.captureScreenshot");
    writeFileSync(join(process.env.SCREENSHOTS, `${name}.png`), Buffer.from(data, "base64"));
  };
  const text = (id) => page.read(`document.getElementById("${id}")?.textContent`);
  const shown = (id) => page.read(`Boolean(document.getElementById("${id}")?.checkVisibility())`);
  const click = (id) => page.read(`document.getElementById("${id}").click()`);
  const clickText = (words) => page.read(`[...document.querySelectorAll("button, a")].find((b) => b.checkVisibility() && b.textContent.trim() === ${JSON.stringify(words)}).click()`);
  const at = (path) => until(path, () => page.read(`location.pathname === "${path}" && document.body?.dataset.ready === "yes"`), 15_000);
  const go = async (path) => { await page.send("Page.navigate", { url: path.startsWith("http") ? path : SITE + path }); await wait(150); };
  const press = presser(page);
  const type = async (id, words) => {
    await page.read(`(() => { const box = document.getElementById("${id}"); box.focus(); box.select(); })()`);
    await page.send("Input.insertText", { text: words });
  };
  const says = (words) => until(`"${words}"`, async () => (await text("problem"))?.includes(words));
  whenStuck(async () => `At ${await page.read("location.href.split('#')[0]")}: "${await text("title")}" "${await text("problem")}" "${await text("status")}"\n`
    + `Problems: ${JSON.stringify(page.problems)}\nServer: ${server.output.slice(-1500)}`);
  const letter = () => page.read("[...document.querySelectorAll('#letter .ink')].map((n) => n.textContent).join('|')");
  const status = () => text("status");
  const holdKey = async () => {
    const key = (type) => page.send("Input.dispatchKeyEvent", { type, code: "AltRight", key: "Alt" });
    await key("rawKeyDown");
    await until("listening", () => page.read("document.body.dataset.state === 'listening'"));
    await wait(900);
    await key("keyUp");
  };
  /** Watch what the page is sent, by wrapping fetch before any of its code runs. */
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const real = window.fetch;
    window.fetch = async (...about) => { const reply = await real(...about); const words = await reply.clone().text();
      const kept = JSON.parse(sessionStorage.getItem("check") ?? "[]"); kept.push([about[0], reply.status, [...reply.headers].join(), words].join(" "));
      sessionStorage.setItem("check", JSON.stringify(kept)); return reply; }; })()` });

  // A new user's first visit, following only what the site says
  await go("/");
  await at("/");
  await clickText("Start writing");
  await at("/signin");
  assert.equal(await text("title"), "Make an account");
  await picture("signup");
  await type("email", ASHA);
  await type("password", "short");
  await click("go");
  await says("at least 10 characters");
  await type("password", PASSWORD);
  await click("show");
  assert.equal(await page.read("document.getElementById('password').type"), "text");
  await press("Enter");
  await until("the next screen", async () => (await text("title")) === "Check your email");
  assert.match(await text("intro"), /asha@example\.com/);
  await picture("check-email");
  assert.equal(world.emails.length, 1);
  await clickText("Sign in instead");
  await type("email", ASHA);
  await type("password", PASSWORD);
  await click("go");
  await says("Confirm your address first");
  assert.equal(await text("title"), "Get a new link");

  const confirm = world.follow(world.emails[0]);
  await go(confirm);
  await at("/signin");
  assert.equal(await text("title"), "Your address is confirmed");
  assert.equal(await page.read("location.href"), `${SITE}/signin`, "the token is taken out of the address");
  await picture("confirmed");
  await go("/icon.svg");
  await go(world.follow(world.emails[0]));
  await at("/signin");
  await says("expired or was already used");
  await picture("used-link");
  await clickText("Sign in instead");
  await type("email", ASHA);
  await type("password", "not the password");
  await click("go");
  await says("email or password is wrong");
  await type("password", PASSWORD);
  await click("go");
  await at("/key");
  step("sign up, confirm by email and sign in lead to the key guide; a used link and a wrong password are explained");

  await wait(2_600);
  await picture("guide");
  await page.read("document.getElementById('step-3').scrollIntoView({ block: 'start' })");
  await picture("guide-steps");
  assert.ok(await shown("key"));
  assert.equal(await page.read("(() => { const a = document.getElementById('open-groq'); return [a.href, a.target, a.rel].join(' '); })()"),
    "https://console.groq.com/keys _blank noopener noreferrer");
  await click("connect");
  await says("Paste your key first");
  await type("key", "sk-something-else");
  await click("connect");
  await says("isn't a Groq key");
  await type("key", GOOD_KEY.replace("good", "gone"));
  await click("connect");
  await says("Groq refused that key");
  await type("key", LIMITED_KEY);
  await click("connect");
  await says("can't use the models");
  await page.read(`navigator.clipboard.writeText(" ${GOOD_KEY} ")`);
  await click("paste");
  await until("the ticks", () => page.read("document.querySelectorAll('.steps .done').length === 4"));
  await click("connect");
  await says("Connected. Your key ends in cdef.");
  assert.equal(await page.read("document.getElementById('key').value"), "", "the box is cleared");
  await picture("connected");
  await click("later");
  await until("the welcome", () => shown("allow"));
  await picture("welcome");
  await click("allow");
  await until("the page", () => page.read("document.body.dataset.ready === 'yes'"), 10_000);
  assert.equal(await page.read("document.body.dataset.view"), "home", "signing in leads home");
  assert.equal(await text("initial"), "a");
  await until("the example", () => shown("letters"));
  await wait(1200);
  await picture("home-first");
  await page.read("document.querySelector('#letters .row').click()");
  await until("it to open", () => page.read("document.body.dataset.view === 'letter'"));
  assert.match(await letter(), /^Bas bolo\. LOUD words/);
  assert.equal(await text("count"), "0 / 3,000");
  await wait(300);
  assert.ok(await page.read("document.querySelector('#letter .block').getBoundingClientRect().top > document.getElementById('roll').clientHeight * .3"), "the example is seen whole");
  await picture("example");
  await click("paper"); // a new look doesn't make the example a letter of yours
  await holdKey();
  await until("the first words", async () => (await status()).startsWith("Typed in"));
  await until("all of them", async () => (await letter()) === SAYING);
  assert.deepEqual(usedKeys, [GOOD_KEY]);
  step("the key guide explains each mistake, connects the key, and leads to the first typed words");

  // Settings
  await click("settings");
  await until("the count", async () => (await text("account-today")).startsWith("1 recording today"));
  assert.equal(await text("account-email"), ASHA);
  assert.equal(await text("account-key"), "Groq key ending in cdef");
  await wait(300);
  await picture("settings");
  await click("sign-out");
  await at("/signin");
  assert.deepEqual([world.sessions.size, (await page.send("Network.getCookies")).cookies.length], [0, 0]);
  await go("/write");
  await at("/signin");
  await go("/");
  await until("the front page", () => page.read("Boolean(document.getElementById('opening'))"));
  step("Settings shows the account and the key's last 4; signing out ends the session");

  // A second account in the same browser
  const other = { id: "", email: RAVI };
  await page.read(`(async () => { await fetch("/auth/signup", { method: "POST", body: JSON.stringify({ email: "${RAVI}", password: "${PASSWORD}" }) }); })()`);
  world.follow(world.emails.at(-1));
  other.id = world.users.get(RAVI).id;
  await clickText("Sign in");
  await at("/signin");
  await type("email", RAVI);
  await type("password", PASSWORD);
  await click("go");
  await at("/key");
  await click("later");
  await at("/");
  await until("an empty list", () => page.read("document.querySelector('.empty')?.textContent.startsWith('No notes yet')"));
  assert.deepEqual(await page.read("[...document.querySelectorAll('#letters .row-name')].map((n) => n.textContent)"), ["An example"], "Ravi must not see Asha's letter");
  await click("home-new");
  await page.send("Page.reload");
  await wait(300);
  await until("the example", async () => (await letter())?.startsWith("Bas bolo"), 10_000); // still nothing saved
  await until("the page", () => page.read("document.body.dataset.ready === 'yes'"));
  for (const each of "Ravi was here") await press(each);
  assert.equal(await letter(), "Ravi was here", "typing clears the example");
  await wait(500);
  await page.send("Input.dispatchKeyEvent", { type: "rawKeyDown", code: "AltRight", key: "Alt" });
  await at("/key"); // no key yet, so talking leads to the guide
  await type("key", RAVI_KEY);
  await click("connect");
  await says("ends in wxyz");
  await click("later");
  await at("/");
  await until("Ravi's letter", async () => (await page.read("document.querySelector('#letters .row-name')?.textContent")) === "Ravi was here");
  await page.read("document.querySelector('#letters .row').click()");
  assert.equal(await letter(), "Ravi was here");
  await holdKey();
  await until("text", async () => (await status()).startsWith("Typed in"));
  assert.deepEqual(usedKeys, [GOOD_KEY, RAVI_KEY]);
  step("two accounts in one browser have separate letters and keys, and talking without a key opens the guide");

  // Asha signs in from another tab while this one shows Ravi's letter
  const { targetId } = await page.send("Target.createTarget", { url: `${SITE}/icon.svg` });
  const port = chrome.output.match(/127\.0\.0\.1:(\d+)/)[1];
  const tab = await until("the tab", async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(({ id }) => id === targetId));
  const second = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve) => { second.onopen = resolve; });
  const inSecond = (expression) => new Promise((resolve) => {
    second.onmessage = ({ data }) => resolve(JSON.parse(data).result?.result?.value);
    second.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  await until("the site", () => inSecond("location.pathname === '/icon.svg'"));
  const ashaId = world.users.get(ASHA).id;
  const signInAsAsha = `fetch("/auth/signin", { method: "POST", body: ${JSON.stringify(JSON.stringify({ email: ASHA, password: PASSWORD }))} }).then((r) => r.status)`;
  assert.equal(await inSecond(signInAsAsha), 200);
  await holdKey();
  await until("the message", async () => (await status()).startsWith("Someone else signed in"));
  assert.equal(usedKeys.length, 2, "Asha's key must not be used for Ravi's letter");
  await inSecond(`localStorage.setItem("syahi.account", "${ashaId}")`); // what the sign-in page does
  await until("Asha's letter", async () => (await letter()) === SAYING, 10_000);
  step("a tab never mixes two accounts: it refuses, then shows the one now signed in");

  // Groq refuses the saved key; then the session ends. The recording is kept both times.
  await until("the page", () => page.read("document.body.dataset.ready === 'yes'"));
  refusing = true;
  await holdKey();
  await until("the message", async () => (await status()).startsWith("Groq no longer accepts your key"));
  assert.equal(await page.read("(() => { const a = document.getElementById('help'); return a.checkVisibility() && [a.textContent, new URL(a.href).pathname, a.target].join(); })()"), "Connect a key,/key,_blank");
  await picture("key-refused");
  refusing = false;
  await click("retry");
  await until("text", async () => (await status()).startsWith("Typed in"));
  world.sessions.clear();
  await holdKey();
  await until("the message", async () => (await status()).startsWith("You're signed out"));
  assert.equal(await inSecond(signInAsAsha), 200);
  await click("retry");
  await until("text", async () => (await status()).startsWith("Typed in"));
  step("a refused key and an ended session keep the recording, say what to do, and Retry works after");

  // Supabase is unreachable: the letters on this device still open
  world.down = true;
  await page.send("Page.reload");
  await wait(300);
  await until("the letter", async () => (await letter())?.includes(SAYING), 10_000);
  assert.match(await status(), /can't reach its accounts/);
  world.down = false;

  // A forgotten password
  await click("settings");
  await wait(200);
  await click("sign-out-everywhere");
  await at("/signin");
  await clickText("Forgot password?");
  await type("email", ASHA);
  await click("go");
  await until("the next screen", async () => (await text("title")) === "Check your email");
  await go(world.follow(world.emails.at(-1)));
  await at("/signin");
  assert.equal(await text("title"), "Choose a new password");
  await picture("reset");
  await type("password", NEW_PASSWORD);
  await click("go");
  await says("Your new password is saved");
  await type("email", ASHA);
  await type("password", NEW_PASSWORD);
  await click("go");
  await at("/");
  step("letters open while Supabase is down; a forgotten password can be replaced");

  // Search everything for keys, passwords and tokens
  replies.push(...await page.read("JSON.parse(sessionStorage.getItem('check'))"));
  assert.ok(replies.length > 15 && replies.some((each) => each.startsWith("/api/key")));
  const stored = await page.read(`(async () => {
    const all = [JSON.stringify(localStorage), document.cookie, document.documentElement.outerHTML, location.href];
    for (const { name } of await indexedDB.databases()) {
      const open = indexedDB.open(name); await new Promise((done) => { open.onsuccess = done; });
      for (const store of open.result.objectStoreNames) { const get = open.result.transaction(store).objectStore(store).getAll();
        await new Promise((done) => { get.onsuccess = done; }); all.push(JSON.stringify(get.result)); }
      open.result.close();
    }
    return all.join("\\n"); })()`);
  assert.ok(/"Ravi"[^]*"was"[^]*"here"/.test(stored), "the search looks in the right place");
  const secrets = [GOOD_KEY, RAVI_KEY, LIMITED_KEY, PASSWORD, NEW_PASSWORD, SECRET, env.KEY_SECRET, "refresh-", "signature-of"];
  const places = { "a reply": replies.join("\n"), "the page or its storage": stored, "the server's output": server.output, "the database": JSON.stringify([...world.rows]) };
  for (const [place, words] of Object.entries(places)) {
    for (const secret of secrets) assert.ok(!words.includes(secret), `${secret} is in ${place}`);
  }
  assert.equal(world.rows.size, 2);
  assert.ok(!server.output.includes("before the rain"), "dictated text is in the server's output");
  step("keys, passwords and tokens are in no reply, page, browser storage or server output, and only encrypted in the database");

  // Deleting the account
  await click("settings");
  await wait(200);
  await click("delete-account");
  await type("leaving-password", "wrong password");
  await picture("delete");
  await click("leaving-now");
  await until("a refusal", async () => (await text("leaving-problem")).startsWith("That password is wrong"));
  await type("leaving-password", NEW_PASSWORD);
  await click("leaving-now");
  await at("/signin");
  assert.equal(await text("problem"), "Your account is deleted.");
  assert.deepEqual([world.users.has(ASHA), world.rows.size, world.rows.has(other.id)], [false, 1, true]);
  assert.deepEqual(await page.read("indexedDB.databases().then((all) => all.map(({ name }) => name))"), [`syahi-${other.id}`]);
  step("deleting an account removes it, its key and its letters here, and nobody else's");

  // Small screens and less motion
  await page.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 700, deviceScaleFactor: 2, mobile: true });
  await clickText("Make an account");
  await picture("phone-signup");
  assert.equal(await page.read("document.documentElement.scrollWidth"), 360);
  await type("email", RAVI);
  await clickText("Sign in instead");
  await type("password", PASSWORD);
  await click("go");
  await at("/");
  await click("settings");
  await wait(300);
  await picture("phone-settings");
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await go("/key");
  await at("/key");
  assert.equal(await page.read("document.documentElement.scrollWidth"), 360);
  assert.equal(await page.read("document.getAnimations().length"), 0);
  await picture("phone-guide");
  await go("/privacy");
  await until("the page", () => page.read("document.querySelector('h1')?.textContent === 'Privacy'"));
  await picture("phone-privacy");
  assert.equal(await page.read("document.documentElement.scrollWidth"), 360);
  step("fits a small phone, and the drawings keep still when the system asks for less motion");

  // The browser's own files, now that everything has been typed into it
  const profile = join(folder, "chrome");
  const files = readdirSync(profile, { recursive: true }).map((name) => join(profile, name)).filter((name) => statSync(name, { throwIfNoEntry: false })?.isFile());
  for (const name of files) {
    let bytes;
    try { bytes = readFileSync(name); } catch { continue; }
    for (const key of [GOOD_KEY, RAVI_KEY]) assert.ok(!bytes.includes(key), `a key is in the browser's file ${name.slice(profile.length)}`);
  }
  assert.ok(files.length > 20);
  step("no key is in any file the browser keeps");

  assert.deepEqual(page.problems, []);
  second.close();
  page.close();
}

await finish(check, "Accounts and keys work in Chrome.");
