// The three jobs the page can ask for. Never log audio, transcripts or results here.

import { edit, GroqError, transcribe, write } from "./groq.js";
import { checkEdit, checkPieces, readChart } from "./pieces.js";
import { romaniseDeep, romaniseText } from "../../web/js/core/romanise.js";
import { wavSeconds } from "./wav.js";

const MAX_AUDIO_BYTES = 10_000_000;
const MAX_AUDIO_SECONDS = 305; // the page stops at 5 minutes
const MAX_TEXT_BYTES = 40_000;
const MAX_TRANSCRIPT = 10_000; // characters; 5 minutes of fast speech is about 6,000
const DEVICE_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** An answer the page knows how to explain to the user. */
class Refusal extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function handleApi(request, env, usage) {
  const jobs = { "/api/transcribe": transcribeJob, "/api/write": writeJob, "/api/edit": editJob };
  try {
    const url = new URL(request.url);
    const job = jobs[url.pathname];
    if (!job) throw new Refusal(404, "not-found");
    if (request.method !== "POST") throw new Refusal(405, "bad-request");
    if (request.headers.get("Origin") !== url.origin) throw new Refusal(403, "bad-request");
    const device = request.headers.get("X-Device") ?? "";
    if (!DEVICE_ID.test(device)) throw new Refusal(400, "bad-request");

    const count = async (name) => {
      const limits = { device: Number(env.DEVICE_LIMIT), total: Number(env.TOTAL_LIMIT) };
      const reached = await usage.take(name, device, limits);
      if (reached) throw new Refusal(429, reached);
    };
    return reply(await job(request, env, count));
  } catch (error) {
    if (error instanceof Refusal) return reply({ error: error.message }, error.status);
    if (error instanceof GroqError) {
      return reply({ error: error.code, retryAfter: error.retryAfter }, 502);
    }
    console.error("Unexpected error:", error?.name); // the message could contain user text
    return reply({ error: "trouble" }, 500);
  }
}

async function readBody(request, limit) {
  const declared = request.headers.get("Content-Length");
  if (declared === null) throw new Refusal(411, "bad-request");
  if (Number(declared) > limit) throw new Refusal(413, "too-large");
  const body = await request.arrayBuffer();
  if (body.byteLength > limit) throw new Refusal(413, "too-large");
  return body;
}

async function transcribeJob(request, env, count) {
  const wav = await readBody(request, MAX_AUDIO_BYTES);
  const seconds = wavSeconds(wav);
  if (seconds === null) throw new Refusal(400, "bad-request");
  if (seconds > MAX_AUDIO_SECONDS) throw new Refusal(413, "too-large");
  await count("speech");
  const { text, words } = await transcribe(env, wav);
  return {
    text: romaniseText(text).trim(),
    words: words.map(({ word, start, end }) => ({ word: romaniseText(word), start, end })),
  };
}

async function readJson(request) {
  const body = await readBody(request, MAX_TEXT_BYTES);
  try {
    return JSON.parse(new TextDecoder().decode(body)) ?? {};
  } catch {
    throw new Refusal(400, "bad-request");
  }
}

function checkText(text) {
  if (typeof text !== "string" || !text.trim()) throw new Refusal(400, "bad-request");
  if (text.length > MAX_TRANSCRIPT) throw new Refusal(413, "too-large");
}

async function writeJob(request, env, count) {
  const { transcript } = await readJson(request);
  checkText(transcript);
  await count("writing");

  // Whatever goes wrong here, the user still gets their words.
  const text = romaniseText(transcript);
  const asSpoken = { pieces: [{ type: "text", text }], asSpoken: true };
  try {
    const pieces = romaniseDeep(await write(env, text));
    const problem = checkPieces(pieces);
    if (problem) console.warn("Writing was unusable:", problem);
    return problem ? asSpoken : { pieces, asSpoken: false };
  } catch (error) {
    if (error instanceof GroqError) return asSpoken;
    throw error;
  }
}

/** Unlike writing, a failed edit has nothing useful to fall back on, so the page offers Retry. */
async function editJob(request, env, count) {
  const { chart: sent, transcript, previous } = await readJson(request);
  checkText(transcript);
  const chart = readChart(sent);
  if (!chart) throw new Refusal(400, "bad-request");
  if (previous) [previous.command, previous.question].forEach(checkText);
  await count("writing");

  const answer = romaniseDeep(await edit(env, chart, romaniseText(transcript), previous));
  const problem = checkEdit(answer);
  if (problem) {
    console.warn("Edit was unusable:", problem);
    throw new GroqError("failed");
  }
  const question = answer.question?.trim() || null;
  return { operations: question ? [] : answer.operations, question };
}
