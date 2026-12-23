// Run with: npm test

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, test } from "node:test";
import { handleApi } from "../src/api.js";
import * as contracts from "../src/contracts.js";
import { editMessage } from "../src/groq.js";
import { checkPieces } from "../src/pieces.js";
import { romaniseText } from "../../web/js/core/romanise.js";
import { take } from "../src/usage.js";
import { encodeWav } from "../../web/js/wav.js";

const SITE = "https://syahi.example";
const DEVICE = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const KEY = "gsk-test-secret";
const SAID = "private words";

const realFetch = globalThis.fetch;
const realConsole = { ...console };
let logs, sent, env, usage;

/** The part of Cloudflare's SQL storage that usage.js needs, on Node's SQLite. */
function memorySql() {
  const db = new DatabaseSync(":memory:");
  return {
    exec(query, ...values) {
      const rows = db.prepare(query).all(...values);
      return { one: () => rows[0] };
    },
  };
}

beforeEach(() => {
  logs = [];
  sent = [];
  for (const level of ["log", "warn", "error"]) console[level] = (...args) => logs.push(args.join(" "));
  const sql = memorySql();
  env = { GROQ_API_KEY: KEY, DEVICE_LIMIT: 2, TOTAL_LIMIT: 3 };
  usage = { take: async (...args) => take(sql, ...args) };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  Object.assign(console, realConsole);
  const everything = logs.join("\n");
  assert.ok(!everything.includes(KEY), "the key must never be logged");
  assert.ok(!everything.includes(SAID), "the user's words must never be logged");
});

function groqAnswers(...answers) {
  globalThis.fetch = async (url, options) => {
    sent.push({ url, ...options });
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer instanceof Error) throw answer;
    return answer.clone();
  };
}

const speechReply = (text = SAID, words = []) => Response.json({ text, words });
const writerReply = (pieces, finish_reason = "stop") =>
  Response.json({ choices: [{ finish_reason, message: { content: JSON.stringify({ pieces }) } }] });
const groqFailure = (status, headers) =>
  Response.json({ error: { message: `about: ${SAID}` } }, { status, headers });

async function ask(job, body, { device = DEVICE, origin = SITE, method = "POST", headers } = {}) {
  const size = body?.byteLength ?? Buffer.byteLength(body ?? "");
  const response = await handleApi(new Request(`${SITE}/api/${job}`, {
    method, body: method === "GET" ? undefined : body,
    headers: { Origin: origin, "X-Device": device, "Content-Length": String(size), ...headers },
  }), env, usage);
  const text = await response.text();
  assert.ok(!text.includes(KEY), "the key must never reach the page");
  return { status: response.status, ...JSON.parse(text) };
}

const clip = (seconds = 1) => encodeWav(new Float32Array(seconds * 16_000));
const speak = (options) => ask("transcribe", clip(), options);
const write = (transcript = SAID) => ask("write", JSON.stringify({ transcript }));

test("transcribe sends the tested settings and returns Latin letters", async () => {
  groqAnswers(speechReply("कल milte hain", [{ word: "कल", start: 0, end: 1 }]));
  const reply = await speak();
  assert.deepEqual(reply, { status: 200, text: "kal milte hain", words: [{ word: "kal", start: 0, end: 1 }] });
  const { url, body, headers } = sent[0];
  assert.equal(url, "https://api.groq.com/openai/v1/audio/transcriptions");
  assert.equal(headers.Authorization, `Bearer ${KEY}`);
  assert.equal(body.get("model"), "whisper-large-v3");
  assert.equal(body.get("language"), "en");
  assert.equal(body.get("prompt"), contracts.SPEECH_PROMPT);
  assert.equal(body.get("timestamp_granularities[]"), "word");
});

test("write returns checked pieces", async () => {
  groqAnswers(writerReply([{ type: "text", text: "Kal मिलते hain." }]));
  const reply = await write("कल milte hain");
  assert.deepEqual(reply.pieces, [{ type: "text", text: "Kal milte hain." }]);
  assert.equal(reply.asSpoken, false);
  assert.equal(JSON.parse(sent[0].body).messages[1].content, "kal milte hain");
});

test("one device has a daily limit", async () => {
  groqAnswers(speechReply());
  assert.equal((await speak()).status, 200);
  assert.equal((await speak()).status, 200);
  const third = await speak();
  assert.deepEqual([third.status, third.error], [429, "device-limit"]);
  assert.equal((await speak({ device: OTHER })).status, 200);
  assert.equal(sent.length, 3, "a refused recording must not reach Groq");
});

test("everyone together has a daily limit", async () => {
  groqAnswers(speechReply());
  for (let i = 3; i < 6; i++) {
    assert.equal((await speak({ device: DEVICE.replace(/1$/, i) })).status, 200);
  }
  assert.equal((await speak()).error, "total-limit");
});

test("speech and writing are counted apart, and counts reset the next day", () => {
  const sql = memorySql();
  const limits = { device: 1, total: 9 };
  assert.equal(take(sql, "speech", DEVICE, limits, "2026-01-01"), null);
  assert.equal(take(sql, "writing", DEVICE, limits, "2026-01-01"), null);
  assert.equal(take(sql, "speech", DEVICE, limits, "2026-01-01"), "device-limit");
  assert.equal(take(sql, "speech", DEVICE, limits, "2026-01-02"), null);
  assert.equal(sql.exec("SELECT COUNT(*) AS n FROM counts").one().n, 1, "old days are deleted");
});

test("oversized or wrong input is refused before it is counted or sent", async () => {
  groqAnswers(speechReply());
  const refused = [
    await ask("transcribe", new Uint8Array(10_000_001)),
    await ask("transcribe", clip(306)),
    await ask("write", JSON.stringify({ transcript: "x".repeat(10_001) })),
    await ask("write", "x".repeat(40_001)),
  ];
  assert.deepEqual(refused.map((r) => [r.status, r.error]), Array(4).fill([413, "too-large"]));
  const bad = [
    await ask("transcribe", new Uint8Array(500)),
    await ask("transcribe", ""),
    await ask("write", "not json"),
    await ask("write", "null"),
    await ask("write", JSON.stringify({ transcript: " " })),
    await speak({ device: "me" }),
  ];
  assert.deepEqual(bad.map((r) => r.status), Array(6).fill(400));
  assert.equal(sent.length, 0);
  assert.equal((await speak()).status, 200);
  assert.equal((await speak()).status, 200, "refused input must not use up the limit");
});

test("other websites and other addresses are refused", async () => {
  groqAnswers(speechReply());
  assert.equal((await speak({ origin: "https://evil.example" })).status, 403);
  assert.equal((await ask("transcribe", null, { method: "GET" })).status, 405);
  assert.equal((await ask("chat", "{}")).status, 404);
  assert.equal(sent.length, 0);
});

test("each Groq failure while transcribing has its own code", async () => {
  env.DEVICE_LIMIT = env.TOTAL_LIMIT = 99;
  const cases = [
    [groqFailure(429, { "retry-after": "7" }), "busy", 7],
    [groqFailure(429, { "retry-after": "840" }), "total-limit", null],
    [groqFailure(401), "trouble", null],
    [groqFailure(500), "failed", null],
    [new TypeError(`network ${SAID}`), "failed", null],
  ];
  for (const [answer, code, retryAfter] of cases) {
    groqAnswers(answer);
    const reply = await speak();
    assert.deepEqual([reply.status, reply.error, reply.retryAfter], [502, code, retryAfter]);
  }
  delete env.GROQ_API_KEY;
  assert.equal((await speak()).error, "trouble");
});

test("if writing fails in any way, the user's own words come back", async () => {
  env.DEVICE_LIMIT = env.TOTAL_LIMIT = 99;
  const badTable = { type: "table", columns: ["a", "b"], rows: [["1"]] };
  const answers = [groqFailure(400), groqFailure(429), new TypeError("x"), writerReply([badTable]),
    writerReply([], "length"), Response.json({}), writerReply(undefined)];
  for (const answer of answers) {
    groqAnswers(answer);
    const reply = await write();
    assert.deepEqual(reply, { status: 200, pieces: [{ type: "text", text: SAID }], asSpoken: true });
  }
});

test("bad tables and charts are caught", () => {
  const chart = (ids, edges) => [{
    type: "diagram", title: "",
    nodes: [...ids].map((id) => ({ id, label: id, shape: "box" })),
    edges: edges.map(([from, to]) => ({ from, to, label: "" })),
  }];
  assert.equal(checkPieces(chart("ab", ["ab"])), null);
  for (const bad of [chart("", []), chart("abcdefghijklm", []), chart("aa", []), chart(" ", []),
    chart("ab", ["ac"]), chart("a", ["aa"]), chart("ab", ["ab", "ab"])]) {
    assert.ok(checkPieces(bad));
  }
});

test("prompts, schema and Devanagari conversion match the tested Python versions", () => {
  const words = "कल मिलते हैं, मीटिंग ज़रूरी है। समझना लड़का करना प्रोजेक्ट Café १२ क्योंकि फ्राइडे "
    + "नाश्टा पढ़ाई ऑफिस हाँ दुःख ऋषि ज्ञान कृपया बैटरी एक्जाम OK?";
  const python = JSON.parse(execFileSync("python3", ["-c", `
import json, sys
import contracts, wer
print(json.dumps([contracts.SPEECH_PROMPT, contracts.COMPOSE_PROMPT, contracts.COMPOSE_SCHEMA,
  contracts.EDIT_PROMPT, contracts.EDIT_SCHEMA,
                  wer.romanise_text(sys.argv[1])]))`, words],
  { cwd: fileURLToPath(new URL("../../bench", import.meta.url)), encoding: "utf8" }));
  assert.deepEqual([contracts.SPEECH_PROMPT, contracts.COMPOSE_PROMPT, contracts.COMPOSE_SCHEMA,
  contracts.EDIT_PROMPT, contracts.EDIT_SCHEMA,
    romaniseText(words)], python);
});

const CHART = { title: "Plan", nodes: [{ id: "n1", label: "Idea, \"big\"", shape: "ellipse" }, { id: "n2", label: "Ship", shape: "box" }],
  edges: [{ from: "n1", to: "n2", label: "" }] };
const OPERATION = { op: "insert_after", node: "n1", to: null, new_id: "new1", label: "टेस्टिंग", shape: "box" };
const editReply = (answer) => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }] });
const change = (body) => ask("edit", JSON.stringify({ chart: CHART, transcript: SAID, ...body }));

test("edit sends the tested request and returns operations in Latin letters", async () => {
  groqAnswers(editReply({ operations: [OPERATION], question: null }));
  assert.deepEqual(await change(), { status: 200, question: null, operations: [{ ...OPERATION, label: "testing" }] });
  const body = JSON.parse(sent[0].body);
  assert.equal(body.messages[0].content, contracts.EDIT_PROMPT);
  assert.deepEqual(body.response_format.json_schema, { name: "diagram_edit", strict: true, schema: contracts.EDIT_SCHEMA });
  const python = execFileSync("python3", ["-c", `
import json, sys
chart = json.loads(sys.argv[1])
print(f"Flowchart:\\n{json.dumps(chart, ensure_ascii=False)}\\n\\nSpoken command:\\n{sys.argv[2]}", end="")`,
  JSON.stringify(CHART), SAID], { encoding: "utf8" });
  assert.equal(body.messages[1].content, python);
});

test("an answer is sent along with the command and question it belongs to", async () => {
  groqAnswers(editReply({ operations: [OPERATION], question: " Kaunsa? " }));
  const reply = await change({ previous: { command: "add testing", question: "Where?" } });
  assert.deepEqual(reply, { status: 200, operations: [], question: "Kaunsa?" }, "a question never comes with changes");
  assert.match(JSON.parse(sent[0].body).messages[1].content, /add testing[^]*Where\?[^]*private words/);
  assert.match(editMessage(CHART, "x"), /Spoken command:\nx$/);
});

test("a bad chart is refused before Groq, and a bad or failed edit is an error", async () => {
  groqAnswers(editReply({ operations: [{ op: "explode" }], question: null }));
  for (const chart of [undefined, {}, { ...CHART, nodes: [] }, { ...CHART, title: 5 }, { ...CHART, nodes: [{ ...CHART.nodes[0], label: "x".repeat(201) }], edges: [] }]) {
    assert.equal((await change({ chart })).status, 400);
  }
  assert.equal((await change({ transcript: " " })).status, 400);
  assert.equal((await change({ previous: { command: "x" } })).status, 400);
  assert.equal(sent.length, 0);
  assert.deepEqual(await change(), { status: 502, error: "failed", retryAfter: null });
  groqAnswers(groqFailure(500));
  assert.equal((await change()).error, "failed");
  assert.equal((await change()).error, "device-limit", "edits count with writing");
});
