// Every address the page can ask for, and the three AI jobs. Never log audio, transcripts, letters or results here.

import * as accounts from "./accounts.js";
import { edit, GroqError, transcribe, write } from "./groq.js";
import { readBody, readJson, Refusal } from "./http.js";
import { decryptKey, findKey } from "./keys.js";
import * as letters from "./letters.js";
import { checkEdit, checkPieces, readChart } from "./pieces.js";
import { romaniseDeep, romaniseText } from "../../web/js/core/romanise.js";
import { whoIsAsking } from "./session.js";
import { SupabaseError } from "./supabase.js";
import { wavSeconds } from "./wav.js";

const MAX_AUDIO_BYTES = 10_000_000;
const MAX_AUDIO_SECONDS = 305; // the page stops at 5 minutes
const MAX_TEXT_BYTES = 40_000;
const MAX_TRANSCRIPT = 10_000; // characters; 5 minutes of fast speech is about 6,000

const ROUTES = {
  "POST /api/transcribe": (context) => aiJob(context, "speech", transcribeJob),
  "POST /api/write": (context) => aiJob(context, "writing", writeJob),
  "POST /api/edit": (context) => aiJob(context, "writing", editJob),
  "GET /api/me": accounts.me,
  "DELETE /api/me": accounts.deleteAccount,
  "PUT /api/key": accounts.connectKey,
  "DELETE /api/key": accounts.disconnectKey,
  "GET /api/letters": letters.listLetters,
  "GET /api/letters/:id": letters.getLetter,
  "PUT /api/letters/:id": letters.putLetter,
  "DELETE /api/letters/:id": letters.eraseLetter,
  "POST /auth/signup": accounts.signUp,
  "POST /auth/again": accounts.sendAgain,
  "POST /auth/signin": accounts.signIn,
  "POST /auth/signout": accounts.signOut,
  "POST /auth/confirm": accounts.confirmed,
  "POST /auth/forgot": accounts.forgotPassword,
  "POST /auth/reset": accounts.resetPassword,
};

export async function handleApi(request, env, usage) {
  const cookies = [];
  const reply = (body, status = 200) => {
    const headers = new Headers({ "Cache-Control": "no-store" });
    for (const cookie of cookies) headers.append("Set-Cookie", cookie);
    return Response.json(body, { status, headers });
  };
  try {
    const url = new URL(request.url);
    const id = url.pathname.match(/^\/api\/letters\/([\w-]{1,64})$/)?.[1];
    const name = `${request.method} ${id ? "/api/letters/:id" : url.pathname}`;
    if (!Object.hasOwn(ROUTES, name)) throw new Refusal(404, "not-found");
    // Browsers send Origin with everything but a plain GET, so other websites can't act for a user.
    if (request.method !== "GET" && request.headers.get("Origin") !== url.origin) throw new Refusal(403, "bad-request");
    return reply(await ROUTES[name]({ request, env, usage, cookies, id }));
  } catch (error) {
    if (error instanceof Refusal) return reply({ error: error.message, retryAfter: error.retryAfter }, error.status);
    if (error instanceof GroqError) return reply({ error: error.code, retryAfter: error.retryAfter }, 502);
    if (error instanceof SupabaseError) return reply({ error: "accounts-down" }, 502);
    console.error("Unexpected error:", error?.name); // the message could contain user text
    return reply({ error: "trouble" }, 500);
  }
}

/** Read and check the request first, then count it, then decrypt the user's key and use it. */
async function aiJob({ request, env, usage, cookies }, kind, job) {
  const { user, extra: row } = await whoIsAsking(request, env, cookies, (id) => findKey(env, id));
  if (!row) throw new Refusal(409, "no-key");
  return job(request, async () => {
    if (!await usage.take(kind, user.id, Number(env.DAILY_LIMIT))) throw new Refusal(429, "daily-limit");
    let key;
    try {
      key = await decryptKey(env, user.id, row);
    } catch {
      console.error("A saved Groq key could not be decrypted. Is KEY_SECRET the one it was saved with?");
      throw new Refusal(409, "key-refused");
    }
    return { url: env.GROQ_URL, key };
  });
}

async function transcribeJob(request, takeKey) {
  const wav = await readBody(request, MAX_AUDIO_BYTES);
  const seconds = wavSeconds(wav);
  if (seconds === null) throw new Refusal(400, "bad-request");
  if (seconds > MAX_AUDIO_SECONDS) throw new Refusal(413, "too-large");
  const { text, words } = await transcribe(await takeKey(), wav);
  return {
    text: romaniseText(text).trim(),
    words: words.map(({ word, start, end }) => ({ word: romaniseText(word), start, end })),
  };
}

function checkText(text) {
  if (typeof text !== "string" || !text.trim()) throw new Refusal(400, "bad-request");
  if (text.length > MAX_TRANSCRIPT) throw new Refusal(413, "too-large");
}

async function writeJob(request, takeKey) {
  const { transcript } = await readJson(request, MAX_TEXT_BYTES);
  checkText(transcript);
  const groq = await takeKey();

  // Whatever goes wrong here, the user still gets their words.
  const text = romaniseText(transcript);
  const asSpoken = { pieces: [{ type: "text", text }], asSpoken: true };
  try {
    const pieces = romaniseDeep(await write(groq, text));
    const problem = checkPieces(pieces);
    if (problem) console.warn("Writing was unusable:", problem);
    return problem ? asSpoken : { pieces, asSpoken: false };
  } catch (error) {
    if (error instanceof GroqError) return asSpoken;
    throw error;
  }
}

/** Unlike writing, a failed edit has nothing useful to fall back on, so the page offers Retry. */
async function editJob(request, takeKey) {
  const { chart: sent, transcript, previous } = await readJson(request, MAX_TEXT_BYTES);
  checkText(transcript);
  const chart = readChart(sent);
  if (!chart) throw new Refusal(400, "bad-request");
  if (previous) [previous.command, previous.question].forEach(checkText);

  const answer = romaniseDeep(await edit(await takeKey(), chart, romaniseText(transcript), previous));
  const problem = checkEdit(answer);
  if (problem) {
    console.warn("Edit was unusable:", problem);
    throw new GroqError("failed");
  }
  const question = answer.question?.trim() || null;
  return { operations: question ? [] : answer.operations, question };
}
