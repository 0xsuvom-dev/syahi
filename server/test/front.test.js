// The rules behind the front page: who sees it, and how typing follows the scroll.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { handleFront, toHttps } from "../src/front.js";
import { countDue, nextCount, progress } from "../../web/js/core/pace.js";

test("signed-in people get the writing page at /, everyone else the front page", async () => {
  const env = { ASSETS: { fetch: async (request) => new Response(new URL(request.url).pathname, { headers: { "Content-Security-Policy": "default-src 'self'" } }) } };
  const ask = (cookie) => handleFront(new Request("http://localhost:8787/", { headers: cookie ? { Cookie: cookie } : {} }), env);
  assert.equal(await (await ask()).text(), "/");
  assert.equal(await (await ask("other=1; syahi-access=")).text(), "/");
  assert.equal(await (await ask("syahi-access=abc")).text(), "/write");
  assert.equal(await (await ask("syahi-refresh=abc")).text(), "/write");
  const { headers } = await ask();
  assert.equal(headers.get("Vary"), "Cookie");
  assert.match(headers.get("Cache-Control"), /private, no-cache/);
  assert.match(headers.get("Content-Security-Policy"), /self/);
});

test("typing reaches the scroll position both ways, never passes it, and takes under half a second", () => {
  for (const [from, to] of [[0, 900], [900, 0], [3, 4], [10, 10]]) {
    let shown = from;
    let frames = 0;
    while (shown !== to) {
      const next = nextCount(shown, to, 16.7, false);
      assert.ok(Math.abs(to - next) < Math.abs(to - shown));
      assert.equal(Math.sign(to - next) * Math.sign(to - from) >= 0, true);
      shown = next;
      frames++;
    }
    assert.ok(frames <= 30, `${from} to ${to} took ${frames} frames`);
  }
});

test("the headline is typed at reading speed", () => {
  let shown = 0;
  let time = 0;
  while (shown !== 48) [shown, time] = [nextCount(shown, 48, 16, true), time + 16];
  assert.ok(time > 900 && time < 1100);
});

test("marks are due once the scroll reaches them", () => {
  const marks = [0, 0, 10, 20, 20, 30].map((at) => ({ at }));
  assert.deepEqual([-1, 0, 9, 10, 20, 99].map((scroll) => countDue(marks, scroll)), [0, 2, 2, 3, 5, 6]);
  assert.deepEqual([0, 100, 150, 200, 300].map((scroll) => progress(scroll, 100, 200)), [0, 0, 0.5, 1, 1]);
});

test("the words for people without JavaScript match the flowchart that is drawn", () => {
  const html = readFileSync(new URL("../../web/index.html", import.meta.url), "utf8");
  const script = readFileSync(new URL("../../web/js/front.js", import.meta.url), "utf8");
  const words = html.match(/<div id="chart"><p>(.*)<\/p>/)[1];
  const labels = [...script.slice(script.indexOf("const ORDER"), script.indexOf("const LOUDNESS")).matchAll(/label: "([^"]+)"/g)].map((found) => found[1]);
  assert.equal(labels.length, 6);
  for (const label of labels) assert.ok(words.includes(label), label);
});

test("an unprotected address always leads to https, except on this computer", () => {
  const go = (url) => toHttps(new Request(url))?.headers.get("Location") ?? null;
  assert.equal(go("http://syahi.example.workers.dev/signin?new"), "https://syahi.example.workers.dev/signin?new");
  assert.equal(go("https://syahi.example.workers.dev/"), null);
  assert.equal(go("http://localhost:8787/"), null);
});
