// Several devices keeping letters the same, through the real server code and a pretend Supabase.

import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { handleApi } from "../src/api.js";
import * as L from "../../web/js/core/letter.js";
import { createSync } from "../../web/js/sync.js";
import { addUser, createSupabase, PUBLIC, SECRET } from "./pretend.js";

const SITE = "https://syahi.example";
const SUPABASE = "https://pretend.supabase.co";
const MARK = "Zebrakhana";
const realFetch = globalThis.fetch;
const realConsole = { ...console };
let world, env, logs;

beforeEach(() => {
  logs = [];
  for (const level of ["log", "warn", "error"]) console[level] = (...args) => logs.push(args.join(" "));
  world = createSupabase();
  globalThis.fetch = (url, options) => world.answer(new Request(url, options));
  env = { SUPABASE_URL: SUPABASE, SUPABASE_SECRET_KEY: SECRET, KEY_SECRET: btoa("k".repeat(32)), LETTER_SECRET: btoa("l".repeat(32)), DAILY_LIMIT: 9 };
});
afterEach(() => {
  globalThis.fetch = realFetch;
  Object.assign(console, realConsole);
  assert.ok(!logs.join().includes(MARK), "a letter was logged");
  assert.ok(!JSON.stringify(world.letters).includes(MARK), "the database holds a readable word");
});

const page = (text, change = {}) => ({ ...L.addPieces(L.createLetter(), [{ type: "text", text }]), ...change });
const more = (letter, text) => L.addPieces(letter, [{ type: "text", text }]);
const words = (letter) => letter.blocks.map(L.blockText).join(" / ");

async function signIn(email) {
  const user = world.users.get(email) ?? addUser(world, email);
  const response = await handleApi(new Request(`${SITE}/auth/signin`, { method: "POST",
    headers: { Origin: SITE, "Content-Length": "99" }, body: JSON.stringify({ email, password: user.password }) }), env, {});
  return response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
}

/** One signed-in browser. `line` is its connection: "up", "down", or "cut" (the server gets it, but no answer comes back). */
async function device(email = "asha@example.com") {
  const cookie = await signIn(email);
  const at = { line: "up", sent: 0, statuses: [], open: null, busy: false, news: 0, elsewhere: new Set(), before: null };
  const ask = async (method, path, body) => {
    if (at.line === "down") throw Object.assign(new Error(), { code: "offline" });
    if (method === "PUT") at.sent++;
    const content = body && JSON.stringify(body);
    const response = await handleApi(new Request(SITE + path, { method, body: content,
      headers: { Cookie: cookie, Origin: SITE, "Content-Length": String(Buffer.byteLength(content ?? "")) } }), env, {});
    const reply = await response.json();
    if (at.line === "cut") throw Object.assign(new Error(), { code: "failed" });
    if (!response.ok) throw Object.assign(new Error(reply.error), { code: reply.error });
    return reply;
  };
  at.ask = ask;
  at.server = {
    listLetters: () => ask("GET", "/api/letters"),
    getLetter: (id) => ask("GET", `/api/letters/${id}`),
    putLetter: async (id, letter, version) => { await at.before?.(id); return ask("PUT", `/api/letters/${id}`, { version, letter }); },
    eraseLetter: (id) => ask("DELETE", `/api/letters/${id}`),
  };
  // The same rules as web/js/store.js, in memory
  const [letters, rows] = [new Map(), new Map()];
  const store = {
    alone: (action) => action(),
    borrow: async (id) => (at.elsewhere.has(id) ? "elsewhere" : at.open?.id === id ? "here" : "free"),
    giveBack() {}, release() {},
    look: async (id) => structuredClone({ record: letters.get(id), row: rows.get(id) }),
    everything: async () => structuredClone({ records: letters, rows }),
    async settle(id, change) {
      const next = change(structuredClone({ record: letters.get(id), row: rows.get(id) })) ?? {};
      for (const [map, value] of [[letters, next.record], [rows, next.row && { id, ...next.row }]]) {
        if (value) map.set(id, value);
        else if (value === null) map.delete(id);
      }
      if (next.extra) letters.set(next.extra.id, next.extra);
    },
    async count() {
      const unsent = [...letters.values()].filter((each) => each.unsent);
      const asking = unsent.filter(({ ask: asks }) => asks).length;
      return { waiting: unsent.length - asking, asking };
    },
  };
  const timers = new Map();
  at.timers = timers;
  const start = () => createSync({ store, server: at.server,
    open: {
      id: () => at.open?.id,
      flush: async () => {},
      replace(letter) { if (at.busy) return false; at.open = letter ?? L.createLetter(); return true; },
      fork(marked) { at.open = { ...at.open, id: crypto.randomUUID(), ...(marked && { copy: true }) }; return at.open; },
    },
    onStatus: (status) => at.statuses.push(status),
    onChange: () => { at.news++; },
    clock: { setTimeout: (action, ms) => { const id = Symbol(); timers.set(id, { action, ms }); return id; }, clearTimeout: (id) => timers.delete(id) },
  });
  at.sync = start();
  at.save = (letter, extra = {}) => {
    letters.set(letter.id, { id: letter.id, letter, unsent: true, ...extra });
    if (at.open?.id === letter.id) at.open = letter;
    at.sync.changed([letter.id]);
    return letter;
  };
  at.erase = (id) => {
    if (rows.has(id)) letters.set(id, { id, erased: true, unsent: true });
    else letters.delete(id);
    at.sync.changed([id]);
  };
  /** Close the tab and open it again: only what is stored is left. */
  at.reopen = () => { at.sync.stop(); timers.clear(); at.open = null; at.line = "up"; at.sync = start(); };
  at.records = letters;
  at.names = () => [...letters.values()].filter(({ erased }) => !erased).map(({ letter }) => (letter.copy ? "copy: " : "") + words(letter)).sort();
  at.code = () => at.statuses.at(-1).code;
  return at;
}
const both = async () => Promise.all([device(), device()]);

test("a letter written on one device appears on another, and so does every change", async () => {
  const [laptop, phone] = await both();
  const letter = laptop.save(page(MARK));
  assert.deepEqual([...laptop.timers.values()].map(({ ms }) => ms), [3000], "sent after a pause, not at every key");
  assert.equal(await laptop.sync.now(), 0);
  assert.equal(laptop.code(), "saved");
  await phone.sync.now();
  assert.deepEqual(phone.records.get(letter.id).letter, letter, "exactly the same letter");
  phone.save(more(letter, "from the phone"));
  await phone.sync.now();
  await laptop.sync.now();
  assert.deepEqual(laptop.names(), [`${MARK} / from the phone`]);
  const news = laptop.news;
  await laptop.sync.now();
  assert.deepEqual([laptop.news, laptop.sent], [news, 1], "nothing is sent or fetched twice");
  assert.equal(world.letters.length, 1);
});

test("writing without internet waits, says so, and is sent later", async () => {
  const [laptop, phone] = await both();
  laptop.line = "down";
  laptop.save(page(MARK));
  assert.equal(await laptop.sync.now(), 1);
  assert.deepEqual([laptop.code(), laptop.statuses.at(-1).waiting], ["offline", 1]);
  assert.ok([...laptop.timers.values()].some(({ ms }) => ms === 15_000), "it tries again by itself");
  await laptop.sync.now();
  assert.ok([...laptop.timers.values()].some(({ ms }) => ms === 30_000), "and waits longer each time");
  laptop.line = "up";
  for (const { action } of [...laptop.timers.values()]) await action();
  await laptop.sync.now();
  await phone.sync.now();
  assert.deepEqual(phone.names(), [MARK]);
});

test("a tab closed before or during sending loses nothing and makes no copy", async () => {
  const [laptop, phone] = await both();
  const letter = laptop.save(page(MARK));
  laptop.reopen(); // before sending
  await laptop.sync.now();
  assert.equal(world.letters.length, 1);

  laptop.save(more(letter, "two"));
  laptop.line = "cut"; // the server has it, but the tab closed before the answer
  await laptop.sync.now();
  laptop.reopen();
  await laptop.sync.now();
  assert.deepEqual([laptop.names(), laptop.code()], [[`${MARK} / two`], "saved"]);

  const third = laptop.save(more(letter, "three"));
  laptop.line = "cut";
  await laptop.sync.now();
  laptop.reopen();
  laptop.save(more(third, "four")); // and written in again before the next sync
  await laptop.sync.now();
  await phone.sync.now();
  assert.deepEqual([laptop.names(), phone.names()], [[`${MARK} / three / four`], [`${MARK} / three / four`]]);
});

test("a letter changed in two places is kept twice, on both devices", async () => {
  const [laptop, phone] = await both();
  const letter = laptop.save(page(MARK));
  await laptop.sync.now();
  await phone.sync.now();
  phone.line = "down";
  phone.save(more(letter, "phone"));
  await phone.sync.now();
  laptop.save(more(letter, "laptop"));
  await laptop.sync.now();
  phone.line = "up";
  assert.equal(await phone.sync.now(), 0);
  await laptop.sync.now();
  for (const each of [laptop, phone]) assert.deepEqual(each.names(), [`${MARK} / laptop`, `copy: ${MARK} / phone`]);
  assert.equal(L.letterName([...phone.records.values()].find(({ letter: { copy } }) => copy).letter), `${MARK} phone (copy)`.replace(" phone", ""));
  await Promise.all([laptop.sync.now(), phone.sync.now()]);
  assert.equal(world.letters.length, 2, "no copies of copies");
});

test("two devices sending at the same moment can't overwrite each other", async () => {
  const [laptop, phone] = await both();
  const letter = laptop.save(page(MARK));
  await laptop.sync.now();
  await phone.sync.now();
  phone.save(more(letter, "phone"));
  laptop.save(more(letter, "laptop"));
  laptop.before = async () => { laptop.before = null; await phone.sync.now(); }; // the phone gets in between
  await laptop.sync.now();
  assert.deepEqual(laptop.names(), [`${MARK} / phone`, `copy: ${MARK} / laptop`]);
});

test("the open letter: never swapped while writing, updated when quiet, and split when both changed it", async () => {
  const [laptop, phone] = await both();
  const letter = laptop.save(page(MARK));
  await laptop.sync.now();
  await phone.sync.now();
  phone.open = letter;
  phone.busy = true;
  const second = laptop.save(more(letter, "two"));
  await laptop.sync.now();
  await phone.sync.now();
  assert.equal(words(phone.open), MARK);
  assert.ok([...phone.timers.values()].some(({ ms }) => ms === 6000), "it looks again soon");
  phone.busy = false;
  await phone.sync.now();
  assert.equal(words(phone.open), `${MARK} / two`);

  laptop.save(more(second, "laptop"));
  await laptop.sync.now();
  phone.busy = true;
  phone.save(more(second, "phone"));
  await phone.sync.now();
  assert.deepEqual([words(phone.open), phone.open.copy, phone.open.id !== letter.id], [`${MARK} / two / phone`, true, true], "goes on writing in the copy");
  assert.deepEqual(phone.names(), [`${MARK} / two / laptop`, `copy: ${MARK} / two / phone`]);
  phone.elsewhere.add(letter.id); // open in another tab, which looks after it
  laptop.save(more(second, "again"));
  await laptop.sync.now();
  await phone.sync.now();
  assert.equal(phone.names()[0], `${MARK} / two / laptop`);
});

test("changes made while a letter is on its way are sent too", async () => {
  const [laptop, phone] = await both();
  const letter = laptop.save(page(MARK));
  laptop.before = () => { laptop.before = null; laptop.save(more(letter, "late")); };
  await laptop.sync.now();
  await laptop.sync.now();
  await phone.sync.now();
  assert.deepEqual(phone.names(), [`${MARK} / late`]);
});

test("the bin travels, and deleted for ever stays deleted, except for changes made elsewhere", async () => {
  const [laptop, phone] = await both();
  const [one, two] = [laptop.save(page(`${MARK} one`)), laptop.save(page(`${MARK} two`))];
  await laptop.sync.now();
  await phone.sync.now();
  laptop.save(L.setDeleted(one, Date.now()));
  await laptop.sync.now();
  await phone.sync.now();
  assert.ok(phone.records.get(one.id).letter.deletedAt);

  phone.line = "down";
  phone.save(more(two, "offline work"));
  laptop.erase(one.id);
  laptop.erase(two.id);
  assert.equal(await laptop.sync.now(), 0);
  assert.equal(laptop.records.size, 0);
  assert.ok(world.letters.every((row) => row.erased && row.encrypted_letter === null && row.iv === null), "the contents are gone");
  phone.line = "up";
  await phone.sync.now();
  assert.deepEqual(phone.names(), [`${MARK} two / offline work`], "unsent work is kept, under a new ID");
  assert.ok(!phone.records.has(two.id));
  await assert.rejects(phone.server.putLetter(one.id, one, 2), { code: "erased" });
  await assert.rejects(phone.server.putLetter(one.id, one, 0), { code: "erased" });
  await assert.rejects(phone.server.getLetter(one.id), { code: "erased" });

  phone.save(one); // a backup is restored
  await phone.sync.now();
  await laptop.sync.now();
  assert.deepEqual(laptop.names(), [`${MARK} one`, `${MARK} two / offline work`]);
});

test("a letter deleted for ever while offline is deleted in the account later", async () => {
  const [laptop, phone] = await both();
  const letter = laptop.save(page(MARK));
  await laptop.sync.now();
  await phone.sync.now();
  phone.line = "down";
  phone.erase(letter.id);
  await phone.sync.now();
  phone.reopen();
  await phone.sync.now();
  await laptop.sync.now();
  assert.deepEqual([laptop.records.size, phone.records.size], [0, 0]);
});

test("a letter that is too big, or a full account, holds nothing else up", async () => {
  const laptop = await device();
  const big = laptop.save(page(`${MARK} `.repeat(6_000)));
  const small = laptop.save(page("small"));
  assert.equal(await laptop.sync.now(), 1);
  assert.equal(laptop.code(), "too-large");
  assert.deepEqual(world.letters.map(({ id }) => id), [small.id]);
  laptop.save({ ...big, blocks: small.blocks });
  assert.equal(await laptop.sync.now(), 0);

  const user = world.users.get("asha@example.com").id;
  for (let i = 0; i < 498; i++) world.letters.push({ user_id: user, id: `old-${i}`, version: 1, erased: false, updated_at: "2026-01-01", encrypted_letter: "x", iv: "x" });
  await assert.rejects(laptop.server.putLetter("one-more", page("x", { id: "one-more" }), 0), { code: "too-many" });
  assert.deepEqual(await laptop.server.putLetter(small.id, small, 1), { version: 2 }, "old letters can still change");
});

test("more letters than one page of the database are all listed", async () => {
  const laptop = await device();
  const user = world.users.get("asha@example.com").id;
  for (let i = 0; i < 2_300; i++) world.letters.push({ user_id: user, id: `old-${i}`, version: 1, erased: true, updated_at: "2026-01-01", encrypted_letter: null, iv: null });
  assert.equal((await laptop.server.listLetters()).letters.length, 2_300);
});

test("letters from before syncing wait for a yes", async () => {
  const laptop = await device();
  laptop.save(page(MARK), { ask: true });
  assert.equal(await laptop.sync.now(), 1, "signing out must warn about it");
  assert.deepEqual([laptop.statuses.at(-1).asking, world.letters.length], [1, 0]);
});

test("one account can't read, change or delete another's letters", async () => {
  const [asha, ravi] = [await device(), await device("ravi@example.com")];
  const letter = asha.save(page(MARK));
  await asha.sync.now();
  await ravi.sync.now();
  assert.equal(ravi.records.size, 0);
  await assert.rejects(ravi.server.getLetter(letter.id), { code: "not-found" });
  await assert.rejects(ravi.server.putLetter(letter.id, page("stolen", { id: letter.id }), 1), { code: "not-found" });
  await ravi.server.eraseLetter(letter.id);
  assert.deepEqual(await ravi.server.putLetter(letter.id, page("mine", { id: letter.id }), 0), { version: 1 }, "his own letter may have the same ID");
  assert.deepEqual((await asha.server.getLetter(letter.id)).letter, letter);

  const [hers, his] = [world.letters.find(({ version, user_id: id }) => id === world.users.get("asha@example.com").id && version), world.letters.at(-1)];
  Object.assign(his, { encrypted_letter: hers.encrypted_letter, iv: hers.iv }); // someone with the database swaps the rows
  await assert.rejects(ravi.server.getLetter(letter.id), { code: "unreadable" });
  for (const id of ["a.b", "x&user_id=eq.1", "..", "a".repeat(65), "%2e"]) await assert.rejects(ravi.server.getLetter(id), { code: "not-found" });
  const outside = await world.answer(new Request(`${SUPABASE}/rest/v1/letters`, { headers: { apikey: PUBLIC } }));
  assert.equal(outside.status, 401);
});

test("a wrong or damaged letter is refused, and an unreadable one doesn't stop the rest", async () => {
  const laptop = await device();
  const letter = page(MARK);
  for (const [id, body, version] of [["other", letter, 0], [letter.id, { ...letter, blocks: 5 }, 0], [letter.id, letter, -1], [letter.id, letter, "1"], [letter.id, null, 0]]) {
    await assert.rejects(laptop.server.putLetter(id, body, version), { code: "bad-request" });
  }
  assert.equal(world.letters.length, 0);
  const good = page("good");
  await laptop.server.putLetter(letter.id, letter, 0);
  await laptop.server.putLetter(good.id, good, 0);
  world.letters[0].iv = world.letters[1].iv;
  await laptop.sync.now();
  assert.deepEqual([laptop.names(), laptop.code()], [["good"], "unreadable"]);
});

test("letters the account has lost are sent again, and an ended session keeps everything", async () => {
  const laptop = await device();
  laptop.save(page(MARK));
  await laptop.sync.now();
  world.letters.length = 0; // the database was restored from an older copy
  await laptop.sync.now();
  assert.equal(world.letters.length, 1);
  laptop.timers.clear();
  world.sessions.clear();
  laptop.save(page("later"));
  assert.equal(await laptop.sync.now(), 1);
  assert.deepEqual([laptop.code(), laptop.records.size], ["signed-out", 2]);
});
