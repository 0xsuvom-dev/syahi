// The recording rules, with a pretend microphone, server and clock.

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createSession, LONGEST_HOLD } from "../../web/js/session.js";
import { sentence } from "../../web/js/messages.js";
import { encodeWav, hasSpeech } from "../../web/js/wav.js";

const TALKING = new Float32Array(16_000).fill(0.1);
const SILENCE = new Float32Array(16_000).fill(0.001);
const WORDS = [{ word: "hello", start: 0, end: 1 }];
const PIECES = [{ type: "text", text: "Hello." }];

let understood, target, edits, heard, now, timer, sound, micOpen, server, states, messages, pieces, session, calls;

beforeEach(() => {
  now = 0;
  timer = null;
  sound = TALKING;
  micOpen = false;
  states = [];
  messages = [];
  pieces = [];
  calls = [];
  target = null;
  understood = () => null;
  edits = [];
  server = {
    edit: async (...args) => (calls.push("edit"), edits.push(args.slice(0, 3)), { operations: ["change"], question: null }),
    transcribe: async () => (calls.push("transcribe"), { text: "hello", words: WORDS }),
    write: async () => (calls.push("write"), { pieces: PIECES, asSpoken: false }),
  };
  session = createSession({
    recorder: {
      start: async () => { micOpen = true; },
      stop: async () => { micOpen = false; return sound; },
      cancel: () => { micOpen = false; },
    },
    server: { transcribe: (...a) => server.transcribe(...a), write: (...a) => server.write(...a),
      edit: (...a) => server.edit(...a) },
    chooseTarget: () => target,
    understand: (...args) => understood(...args),
    onCommand: (command) => { calls.push(command); return "undone"; },
    onEdit: (...args) => { edits.push(args); return "edited"; },
    onState: (state, message) => {
      states.push(state);
      if (message) messages.push(message.code);
      assert.equal(typeof sentence(state, message), "string");
    },
    onPieces: (added, voice) => { pieces.push(...added); heard = voice; },
    clock: {
      performance: { now: () => now },
      setTimeout: (run, delay) => { timer = { run, delay }; },
      clearTimeout: () => { timer = null; },
    },
  });
});

async function hold(milliseconds = 1000) {
  await session.press();
  now += milliseconds;
  await session.release();
}

test("hold, talk, release", async () => {
  await hold();
  assert.deepEqual(pieces, PIECES);
  assert.deepEqual([...new Set(states)], ["starting", "listening", "reading", "writing", "idle"]);
  assert.deepEqual(messages, ["done"]);
  assert.deepEqual(heard, { words: WORDS, samples: TALKING });
  assert.equal(micOpen, false);
});

test("short holds and silence are never sent", async () => {
  await hold(299);
  sound = SILENCE;
  await hold();
  assert.deepEqual(messages, ["too-short", "silence"]);
  assert.deepEqual(calls, []);
  assert.equal(micOpen, false);
});

test("letting go before the microphone opens cancels", async () => {
  const opening = session.press();
  await session.release();
  await opening;
  assert.equal(session.state, "idle");
  assert.equal(micOpen, false);
});

test("recording stops by itself at 5 minutes and is processed", async () => {
  await session.press();
  assert.equal(timer.delay, LONGEST_HOLD);
  now += LONGEST_HOLD;
  await timer.run();
  assert.deepEqual(pieces, PIECES);
});

test("a failed recording is kept until Retry works", async () => {
  const working = server.transcribe;
  server.transcribe = async () => { throw Object.assign(new Error(), { code: "offline" }); };
  await hold();
  assert.equal(session.state, "failed");
  await session.press();
  assert.equal(session.state, "failed", "a new recording must not replace the saved one");
  await session.retry();
  assert.equal(session.state, "failed");
  server.transcribe = working;
  await session.retry();
  assert.deepEqual(pieces, PIECES);
  assert.equal(session.state, "idle");
});

test("if writing fails, the spoken words are typed", async () => {
  server.write = async () => { throw new Error(); };
  await hold();
  assert.deepEqual(pieces, [{ type: "text", text: "hello" }]);
  assert.deepEqual(messages, ["as-spoken"]);
});

test("Esc stops a recording, and drops a result that arrives later", async () => {
  await session.press();
  session.cancel();
  assert.equal(micOpen, false);

  let answer, signal;
  server.transcribe = (wav, given) => { signal = given; return new Promise((r) => { answer = r; }); };
  const waiting = hold();
  await new Promise(setImmediate);
  await session.press();
  assert.equal(messages.at(-1), "still-writing");
  session.cancel();
  assert.ok(signal.aborted);
  answer({ text: "late" });
  await waiting;
  assert.deepEqual(pieces, []);
  assert.equal(session.state, "idle");
});

test("a blocked microphone is explained", async () => {
  const blocked = createSession({
    recorder: { start: async () => { throw Object.assign(new Error(), { code: "mic-blocked" }); } },
    onState: (state, message) => message && messages.push(message.code),
  });
  await blocked.press();
  assert.deepEqual(messages, ["mic-blocked"]);
  assert.equal(blocked.state, "idle");
});

test("speech is told apart from silence, and WAV is written correctly", () => {
  assert.ok(hasSpeech(TALKING));
  assert.ok(!hasSpeech(SILENCE));
  assert.ok(!hasSpeech(new Float32Array(16_000).fill(0.5, 0, 1600)), "a 0.1 s click is not speech");
  const view = new DataView(encodeWav(new Float32Array([0, 1, -1, 2])));
  assert.deepEqual([44, 46, 48, 50].map((at) => view.getInt16(at, true)), [0, 32767, -32767, 32767]);
});

test("a recording goes where it was aimed when it started", async () => {
  target = { chart: "chart", previous: "question" };
  await session.press();
  target = null; // the user clicks elsewhere while talking
  now += 1000;
  await session.release();
  assert.deepEqual(edits, [["chart", "hello", "question"],
    [{ chart: "chart", previous: "question" }, { operations: ["change"], question: null }, "hello"]]);
  assert.deepEqual(pieces, []);
  assert.deepEqual(messages, ["edited"]);
  await hold();
  assert.deepEqual(pieces, PIECES, "the next one goes to the page");
});

test("a failed edit changes nothing, and Retry doesn't listen twice", async () => {
  target = { chart: "chart" };
  const working = server.edit;
  server.edit = async () => { throw Object.assign(new Error(), { code: "offline" }); };
  await hold();
  assert.equal(session.state, "failed");
  assert.deepEqual([edits, pieces], [[], []]);
  server.edit = working;
  await session.retry();
  assert.deepEqual(calls, ["transcribe", "edit"]);
  assert.deepEqual(messages.at(-1), "edited");
});

test("cancel says whether there was anything to cancel", async () => {
  assert.equal(session.cancel(), false);
  await session.press();
  assert.equal(session.cancel(), true);
});

test("common sense skips the writing request, and only that", async () => {
  understood = () => ({ pieces: PIECES });
  await hold();
  assert.deepEqual([calls, messages, pieces], [["transcribe"], ["done"], PIECES]);

  calls = [];
  understood = () => ({ command: "undo" });
  await hold();
  assert.deepEqual([calls, messages.at(-1), session.state], [["transcribe", "undo"], "undone", "idle"]);

  calls = [];
  edits = [];
  target = { chart: { id: "c" }, previous: null };
  understood = (transcript, chart) => ({ change: { operations: [transcript, chart], question: null } });
  await hold();
  assert.deepEqual(calls, ["transcribe"]);
  assert.deepEqual(edits, [[target, { operations: ["hello", target], question: null }, "hello"]]);
});
