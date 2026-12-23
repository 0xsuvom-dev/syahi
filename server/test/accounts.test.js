// Accounts and Groq keys, against a pretend Supabase and Groq.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, test } from "node:test";
import { handleApi } from "../src/api.js";
import { decryptKey } from "../src/keys.js";
import { forget, take, used } from "../src/usage.js";
import { encodeWav } from "../../web/js/wav.js";
import { createSupabase, GOOD_KEY, groqModels, LIMITED_KEY, PUBLIC, SECRET } from "./pretend.js";

const SITE = "https://syahi.example";
const SUPABASE = "https://pretend.supabase.co";
const EMAIL = "asha@example.com";
const PASSWORD = "correct horse battery";
const KEY_SECRET = btoa("0123456789abcdef0123456789abcdef");
const NOTHING_SECRET = [GOOD_KEY, LIMITED_KEY, PASSWORD, SECRET, KEY_SECRET];

const realFetch = globalThis.fetch;
const realConsole = { ...console };
let world, env, usage, logs, replies, groqSent, groqAnswer;

beforeEach(() => {
  logs = [];
  replies = [];
  groqSent = [];
  groqAnswer = groqModels;
  for (const level of ["log", "warn", "error"]) console[level] = (...args) => logs.push(args.join(" "));
  world = createSupabase();
  globalThis.fetch = async (url, options) => {
    const request = new Request(url, options);
    if (url.startsWith(SUPABASE)) return world.answer(request);
    groqSent.push(request.headers.get("Authorization"));
    return groqAnswer(request);
  };
  const db = new DatabaseSync(":memory:");
  const sql = { exec: (query, ...values) => { const rows = db.prepare(query).all(...values); return { one: () => rows[0] }; } };
  usage = { take: async (...a) => take(sql, ...a), used: async (...a) => used(sql, ...a), forget: async (...a) => forget(sql, ...a) };
  env = { SUPABASE_URL: SUPABASE, SUPABASE_SECRET_KEY: SECRET, KEY_SECRET, DAILY_LIMIT: 200 };
});

afterEach(() => { // after every test, whatever it did
  globalThis.fetch = realFetch;
  Object.assign(console, realConsole);
  for (const secret of [...NOTHING_SECRET, EMAIL, "refresh-", "signature-of", "private:"]) {
    assert.ok(!logs.join("\n").includes(secret), `${secret} was logged`);
  }
  for (const { text, headers } of replies) {
    for (const secret of NOTHING_SECRET) assert.ok(!text.includes(secret) && !headers.includes(secret), `${secret} was in a reply`);
    assert.ok(!/refresh-|signature-of/.test(text), "a token was in the body of a reply");
  }
});

/** A small browser: it keeps cookies and sends them back. */
function browser(site = SITE) {
  const jar = new Map();
  const ask = async (method, path, body, { origin = site, ip, shown } = {}) => {
    const content = body instanceof Uint8Array || body instanceof ArrayBuffer ? body : JSON.stringify(body);
    const response = await handleApi(new Request(site + path, {
      method, body: content,
      headers: { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(origin && { Origin: origin }), ...(shown && { "X-Account": shown }), ...(ip && { "CF-Connecting-IP": ip }),
        "Content-Length": String(content?.byteLength ?? Buffer.byteLength(content ?? "")) },
    }), env, usage);
    const text = await response.text();
    const set = response.headers.getSetCookie();
    for (const cookie of set) {
      const [, name, value, age] = cookie.match(/^([^=]+)=([^;]*);.*Max-Age=(\d+)/);
      if (age === "0") jar.delete(name);
      else jar.set(name, value);
    }
    const headers = [...response.headers].filter(([name]) => name !== "set-cookie").join();
    replies.push({ text, headers });
    return { status: response.status, set, headers, ...JSON.parse(text) };
  };
  return { ask, jar, post: (path, body, options) => ask("POST", path, body, options) };
}

async function account(email = EMAIL, password = PASSWORD) {
  const visitor = browser();
  await visitor.post("/auth/signup", { email, password });
  world.follow(world.emails.at(-1));
  const reply = await visitor.post("/auth/signin", { email, password });
  assert.equal(reply.status, 200);
  return visitor;
}
const wav = () => encodeWav(new Float32Array(16_000));
const fragment = (address) => new URLSearchParams(new URL(address).hash.slice(1));

test("sign up, confirm, sign in, connect a key and record", async () => {
  const visitor = browser();
  assert.deepEqual([(await visitor.post("/auth/signup", { email: ` ${EMAIL} `, password: PASSWORD })).sent, visitor.jar.size], [true, 0]);
  assert.equal((await visitor.post("/auth/signin", { email: EMAIL, password: PASSWORD })).error, "not-confirmed");
  const address = world.follow(world.emails[0]);
  assert.ok(address.startsWith(`${SITE}/signin?link=confirm#`));
  await visitor.post("/auth/confirm", { token: fragment(address).get("access_token") });
  assert.equal(world.sessions.size, 0, "the link's own session is ended");

  const signedIn = await visitor.post("/auth/signin", { email: EMAIL, password: PASSWORD });
  assert.equal(signedIn.connected, false);
  assert.equal(signedIn.set.length, 2);
  for (const cookie of signedIn.set) assert.match(cookie, /^__Host-\w+=[^;]+; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
  assert.equal(signedIn.headers.includes("no-store"), true);
  assert.equal((await visitor.post("/api/transcribe", wav())).error, "no-key");

  assert.equal((await visitor.ask("PUT", "/api/key", { key: ` ${GOOD_KEY}\n` })).last4, "cdef");
  const { id, email, key, today } = await visitor.ask("GET", "/api/me", undefined, { origin: null });
  assert.deepEqual([id, email, key, today], [signedIn.id, EMAIL, { last4: "cdef" }, 0]);
  groqAnswer = () => Response.json({ text: "hello", words: [] });
  assert.equal((await visitor.post("/api/transcribe", wav())).text, "hello");
  assert.equal(groqSent.at(-1), `Bearer ${GOOD_KEY}`);
  assert.equal((await visitor.ask("GET", "/api/me")).today, 1);
});

test("nothing reveals whether an address has an account", async () => {
  await account();
  const same = async (path, body) => {
    const known = await browser().post(path, { email: EMAIL, ...body });
    const unknown = await browser().post(path, { email: "nobody@example.com", ...body });
    assert.deepEqual(known, unknown, path);
    return known;
  };
  await same("/auth/signup", { password: PASSWORD });
  await same("/auth/again");
  await same("/auth/forgot");
  assert.equal((await same("/auth/signin", { password: "not the password" })).error, "wrong-password");
  world.emailsLeft = 0; // Supabase refuses only for addresses it would really write to
  await same("/auth/forgot");
  assert.ok(logs.some((line) => line.includes("limit on emails")), "the owner can see why no email came");
});

test("bad addresses and passwords are refused before Supabase", async () => {
  const visitor = browser();
  const error = async (body) => (await visitor.post("/auth/signup", body)).error;
  for (const email of [undefined, 5, "", "a@b", "a b@c.de", `${"x".repeat(250)}@c.de`]) assert.equal(await error({ email, password: PASSWORD }), "bad-email");
  for (const password of [undefined, {}, "short", "९".repeat(9)]) assert.equal(await error({ email: EMAIL, password }), "short-password");
  assert.equal(await error({ email: EMAIL, password: "x".repeat(73) }), "long-password");
  for (const body of [[], null, "text"]) assert.equal(await error(body), "bad-email");
  assert.equal((await visitor.post("/auth/signup", { email: EMAIL, password: "x".repeat(20_000) })).status, 413);
  assert.equal(world.users.size, 0);
});

test("too many attempts are refused, and counted by visitor, not by our server", async () => {
  await account();
  const visitor = browser();
  await visitor.post("/auth/signin", { email: EMAIL, password: "wrong wrong wrong" }, { ip: "203.0.113.9" });
  assert.deepEqual(world.ips, ["203.0.113.9"]);
  world.limited = true;
  const reply = await visitor.post("/auth/signin", { email: EMAIL, password: PASSWORD });
  assert.deepEqual([reply.status, reply.error, visitor.jar.size], [429, "too-many-tries", 0]);
});

test("a used or expired link says so", async () => {
  const visitor = await account();
  await visitor.post("/auth/forgot", { email: EMAIL });
  const sent = world.emails.at(-1);
  const token = fragment(world.follow(sent)).get("access_token");
  assert.equal(fragment(world.follow(sent)).get("error_code"), "otp_expired");
  assert.equal((await visitor.post("/auth/reset", { token: "made.up.token", password: "another good one" })).error, "link-expired");
  assert.equal((await visitor.post("/auth/reset", { password: "another good one" })).error, "link-expired");
  assert.equal((await visitor.post("/auth/reset", { token, password: "short" })).error, "short-password");
  assert.equal((await visitor.post("/auth/reset", { token, password: PASSWORD })).error, "same-password");
  assert.equal((await visitor.post("/auth/reset", { token, password: "another good one" })).changed, true, "the link still works after a refusal");
  assert.equal((await visitor.post("/auth/reset", { token, password: "a third good one" })).error, "link-expired", "but only once");
});

test("a new password ends every open session", async () => {
  const [laptop, phone] = [await account(), browser()];
  await phone.post("/auth/signin", { email: EMAIL, password: PASSWORD });
  await browser().post("/auth/forgot", { email: EMAIL });
  await browser().post("/auth/reset", { token: fragment(world.follow(world.emails.at(-1))).get("access_token"), password: "another good one" });
  for (const each of [laptop, phone]) {
    assert.deepEqual([(await each.ask("GET", "/api/me")).error, each.jar.size], ["signed-out", 0]);
  }
  assert.equal((await phone.post("/auth/signin", { email: EMAIL, password: PASSWORD })).error, "wrong-password");
});

test("sign out here, and everywhere", async () => {
  const [laptop, phone] = [await account(), browser()];
  await phone.post("/auth/signin", { email: EMAIL, password: PASSWORD });
  const stolen = new Map(phone.jar);
  await phone.post("/auth/signout", {});
  assert.equal(phone.jar.size, 0);
  for (const [name, value] of stolen) phone.jar.set(name, value);
  assert.equal((await phone.ask("GET", "/api/me")).error, "signed-out", "old cookies are useless");
  assert.equal((await laptop.ask("GET", "/api/me")).status, 200);
  await phone.post("/auth/signin", { email: EMAIL, password: PASSWORD });
  await laptop.post("/auth/signout", { everywhere: true });
  assert.equal((await phone.ask("GET", "/api/me")).error, "signed-out");
  world.down = true;
  assert.equal((await laptop.post("/auth/signout", {})).signedOut, true, "signing out here always works");
});

test("a session renews itself, and forged or missing ones are refused", async () => {
  const visitor = await account();
  const other = await account("ravi@example.com");
  world.life = -10; // tokens made now have already run out
  await visitor.post("/auth/signin", { email: EMAIL, password: PASSWORD });
  world.life = 3600;
  const old = visitor.jar.get("__Host-refresh");
  const renewed = await visitor.ask("GET", "/api/me");
  assert.deepEqual([renewed.status, renewed.set.length], [200, 2]);
  assert.notEqual(visitor.jar.get("__Host-refresh"), old);

  const [head, , signature] = visitor.jar.get("__Host-access").split(".");
  const [, body] = other.jar.get("__Host-access").split(".");
  const forged = [`${head}.${body}.${signature}`, `${head}.${body}.x`, "x", "a.b.c",
    `${head}.${Buffer.from(JSON.stringify({ sub: "x' or 1=1", exp: 9e9 })).toString("base64url")}.${signature}`];
  for (const token of forged) {
    for (const [method, path, sent] of [["GET", "/api/me"], ["PUT", "/api/key", { key: GOOD_KEY }], ["DELETE", "/api/key"], ["POST", "/api/write", { transcript: "x" }],
      ["DELETE", "/api/me", { password: PASSWORD }], ["POST", "/auth/signout", { everywhere: true }]]) {
      const thief = browser();
      thief.jar.set("__Host-access", token);
      const reply = await thief.ask(method, path, sent);
      assert.deepEqual([reply.status, reply.error], [401, "signed-out"], `${method} ${path}`);
    }
  }
  assert.equal((await browser().post("/api/transcribe", wav())).status, 401);
  assert.equal(world.rows.size, 0);
});

test("other websites can't act for a user", async () => {
  const visitor = await account();
  await visitor.ask("PUT", "/api/key", { key: GOOD_KEY });
  for (const origin of ["https://evil.example", "null", null, "http://syahi.example"]) {
    for (const [method, path] of [["POST", "/auth/signin"], ["POST", "/auth/signout"], ["POST", "/auth/reset"], ["PUT", "/api/key"], ["DELETE", "/api/key"], ["DELETE", "/api/me"], ["POST", "/api/write"]]) {
      assert.equal((await visitor.ask(method, path, { transcript: "x" }, { origin })).status, 403, `${method} ${path}`);
    }
  }
  assert.equal(world.rows.size, 1);
  assert.equal((await visitor.ask("GET", "/auth/signin")).status, 404);
  assert.equal((await visitor.ask("GET", "/api/key")).status, 404, "no address returns the key");
});

test("a tab still showing one account can't use another's session", async () => {
  const [asha, ravi] = [await account(), await account("ravi@example.com")];
  await ravi.ask("PUT", "/api/key", { key: GOOD_KEY });
  const { id } = await asha.ask("GET", "/api/me");
  const before = groqSent.length;
  for (const [method, path, body] of [["POST", "/api/transcribe", wav()], ["DELETE", "/api/key"], ["DELETE", "/api/me", { password: PASSWORD }]]) {
    assert.equal((await ravi.ask(method, path, body, { shown: id })).error, "other-account");
  }
  assert.deepEqual([groqSent.length, world.users.size, world.rows.size], [before, 2, 1]);
});

test("a key is checked before it is saved, and each problem is named", async () => {
  const visitor = await account();
  const connect = async (key) => (await visitor.ask("PUT", "/api/key", { key })).error;
  for (const key of [undefined, 5, "", "sk-something", "gsk_short", `${GOOD_KEY}\nX: y`]) assert.equal(await connect(key), "not-a-key");
  assert.equal(groqSent.length, 0);
  assert.equal(await connect(GOOD_KEY.replace("good", "gone")), "key-refused");
  assert.equal(await connect(LIMITED_KEY), "key-not-allowed");
  groqAnswer = () => Response.json({}, { status: 429, headers: { "retry-after": "9" } });
  assert.equal(await connect(GOOD_KEY), "busy");
  groqAnswer = () => { throw new TypeError(GOOD_KEY); };
  assert.equal(await connect(GOOD_KEY), "failed");
  assert.equal(world.rows.size, 0);
});

test("the database alone is useless, and rows can't be swapped", async () => {
  const [asha, ravi] = [await account(), await account("ravi@example.com")];
  await asha.ask("PUT", "/api/key", { key: GOOD_KEY });
  const [[id, row]] = world.rows;
  assert.ok(!JSON.stringify(row).includes(GOOD_KEY.slice(4, 14)));
  assert.equal(await decryptKey(env, id, row), GOOD_KEY);
  const thief = { KEY_SECRET: btoa("another secret, also 32 bytes ok") };
  await assert.rejects(decryptKey(thief, id, row));

  const other = (await ravi.ask("GET", "/api/me")).id;
  world.rows.set(other, { ...row, user_id: other });
  groqAnswer = () => assert.fail("another user's key was used");
  assert.equal((await ravi.post("/api/transcribe", wav())).error, "key-refused");

  await asha.ask("PUT", "/api/key", { key: GOOD_KEY }).catch(() => {});
  groqAnswer = groqModels;
  await asha.ask("PUT", "/api/key", { key: GOOD_KEY });
  assert.notEqual(world.rows.get(id).iv, row.iv, "a fresh random value every time");

  const outside = await world.answer(new Request(`${SUPABASE}/rest/v1/groq_keys`, { headers: { apikey: PUBLIC } }));
  assert.equal(outside.status, 401);
});

test("removing the key, and deleting the account", async () => {
  const [visitor, other] = [await account(), await account("ravi@example.com")];
  for (const each of [visitor, other]) await each.ask("PUT", "/api/key", { key: GOOD_KEY });
  await visitor.ask("DELETE", "/api/key");
  assert.equal((await visitor.ask("GET", "/api/me")).key, null);
  await visitor.ask("PUT", "/api/key", { key: GOOD_KEY });

  const stolen = new Map(visitor.jar);
  assert.equal((await visitor.ask("DELETE", "/api/me", { password: "not the password" })).error, "wrong-password");
  assert.equal(world.users.size, 2);
  assert.equal((await visitor.ask("DELETE", "/api/me", { password: PASSWORD })).deleted, true);
  assert.deepEqual([world.users.size, world.rows.size, visitor.jar.size], [1, 1, 0]);
  for (const [name, value] of stolen) visitor.jar.set(name, value);
  assert.equal((await visitor.ask("GET", "/api/me")).error, "signed-out");
  assert.equal((await other.ask("GET", "/api/me")).key.last4, "cdef", "nobody else is touched");
});

test("if Supabase is down or set up wrongly, nobody is signed out or let in", async () => {
  const visitor = await account();
  world.down = true;
  for (const [method, path] of [["GET", "/api/me"], ["POST", "/api/write"], ["DELETE", "/api/key"]]) {
    const reply = await visitor.ask(method, path, method === "GET" ? undefined : { transcript: "x" });
    assert.deepEqual([reply.status, reply.error, reply.set.length], [502, "accounts-down", 0]);
  }
  world.down = false;
  env.SUPABASE_SECRET_KEY = PUBLIC; // the wrong key pasted
  assert.equal((await visitor.ask("GET", "/api/me")).error, "accounts-down");
  env.SUPABASE_SECRET_KEY = SECRET;
  env.KEY_SECRET = "too short";
  assert.equal((await visitor.ask("PUT", "/api/key", { key: GOOD_KEY })).error, "trouble");
  assert.equal(world.rows.size, 0);
});

test("on this Mac, cookies also work in Safari; anywhere else they are always secure", async () => {
  await account();
  const names = async (site) => (await browser(site).post("/auth/signin", { email: EMAIL, password: PASSWORD })).set.join();
  assert.match(await names("http://localhost:8787"), /^syahi-access=[^,]*HttpOnly; SameSite=Lax,/);
  for (const site of ["http://syahi.example", "https://localhost"]) assert.match(await names(site), /^__Host-access=.*Secure/);
});
