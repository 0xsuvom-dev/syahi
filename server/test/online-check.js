// Looks at the live site from outside, without signing in. Run with: npm run check:online -- https://the-address

import assert from "node:assert/strict";

const site = new URL(process.argv[2] ?? "").origin;
const get = (path, options) => fetch(site + path, { redirect: "manual", ...options });
const post = (path, body, origin = site) => get(path, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });
const step = (name) => console.log(`ok  ${name}`);

const pages = await Promise.all(["/", "/signin", "/key", "/write", "/privacy"].map((path) => get(path)));
for (const page of pages) {
  assert.equal(page.status, 200, page.url);
  assert.match(page.headers.get("content-security-policy"), /default-src 'self'/, page.url);
  assert.match(page.headers.get("strict-transport-security"), /max-age/, page.url);
}
assert.match(await pages[0].text(), /Syahi likh degi/);
step("every page opens, with its security headers");

for (const path of ["/", "/signin?new", "/key", "/write", "/privacy", "/auth/signin"]) {
  const plain = await fetch(site.replace("https:", "http:") + path, { redirect: "manual" });
  assert.equal(plain.headers.get("location"), site + path, `http://…${path} stays unprotected`);
}
step("http:// always leads to https://");

const me = await get("/api/me");
assert.equal(me.status, 401);
assert.equal(me.headers.get("cache-control"), "no-store");
const stranger = { email: "nobody@example.com", password: "not-a-real-password" };
assert.equal((await post("/auth/signin", stranger, "https://example.com")).status, 403);
step("nothing is shown to a stranger, and other websites are refused");

const answer = await post("/auth/signin", stranger);
const { error } = await answer.json();
assert.ok(answer.status >= 400 && answer.status < 500, `Supabase can't be reached: ${answer.status} ${error}`);
step("the server reaches Supabase with its secret key");

for (const path of ["/.env", "/.DS_Store", "/wrangler.jsonc", "/src/worker.js", "/server/README.md"]) assert.equal((await get(path)).status, 404, path);
step("no private file is there");
console.log(`\n${site} works.`);
