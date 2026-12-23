// How the page explains a failed request.

import assert from "node:assert/strict";
import { test } from "node:test";
import { transcribe } from "../../web/js/server.js";

test("no internet is recognised, with or without a reachable server", async () => {
  const saved = new Map();
  globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  const failsWith = async (onLine, answer, code) => {
    Object.defineProperty(globalThis, "navigator", { value: { onLine }, configurable: true });
    globalThis.fetch = answer;
    await assert.rejects(transcribe(new ArrayBuffer(1), new AbortController().signal), { code });
  };
  const refused = (error) => async () => Response.json({ error }, { status: 502 });
  const unreachable = async () => { throw new TypeError(); };
  await failsWith(false, refused("failed"), "offline");
  await failsWith(false, unreachable, "offline");
  await failsWith(true, refused("failed"), "failed");
  await failsWith(true, unreachable, "failed");
  await failsWith(true, refused("busy"), "busy");
});
