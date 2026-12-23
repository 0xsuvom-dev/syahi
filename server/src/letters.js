// Letters in the account, compressed and encrypted. Never log one.

import { readLetter } from "../../web/js/core/letter-check.js";
import { readJson, Refusal } from "./http.js";
import { seal, unseal } from "./seal.js";
import { whoIsAsking } from "./session.js";
import { ALREADY_THERE, table } from "./supabase.js";

const MOST_BYTES = 256_000;
const MOST_LETTERS = 500;
const MOST_ROWS = 5_000; // with those deleted for ever
const PAGE = 1_000; // Supabase returns no more rows than this at once

const label = (userId, id) => `syahi letter ${userId} ${id}`;
const row = (userId, id) => `letters?user_id=eq.${userId}&id=eq.${id}`;
const through = (bytes, stream) => new Response(new Blob([bytes]).stream().pipeThrough(stream));

async function lock(env, userId, letter) {
  const small = await through(JSON.stringify(letter), new CompressionStream("gzip")).arrayBuffer();
  const { sealed, iv } = await seal(env.LETTER_SECRET, label(userId, letter.id), small);
  return { encrypted_letter: sealed, iv };
}

async function unlock(env, userId, id, { encrypted_letter, iv }) {
  try {
    const small = await unseal(env.LETTER_SECRET, label(userId, id), { sealed: encrypted_letter, iv });
    return await through(small, new DecompressionStream("gzip")).json();
  } catch {
    console.error("A saved letter could not be opened. Is LETTER_SECRET the one it was saved with?");
    throw new Refusal(500, "unreadable");
  }
}

async function allRows(env, userId) {
  const all = [];
  for (let page = []; page.length === PAGE || !all.length; ) {
    page = await table(env, "GET", `letters?user_id=eq.${userId}&select=id,version,erased&order=updated_at.desc,id&limit=${PAGE}&offset=${all.length}`);
    if (!page.length) break;
    all.push(...page);
  }
  return all;
}

/** Newest first. */
export async function listLetters({ request, env, cookies }) {
  const { extra } = await whoIsAsking(request, env, cookies, (userId) => allRows(env, userId));
  return { letters: extra };
}

export async function getLetter({ request, env, cookies, id }) {
  const { user, extra } = await whoIsAsking(request, env, cookies,
    (userId) => table(env, "GET", `${row(userId, id)}&select=version,erased,encrypted_letter,iv`));
  if (!extra.length) throw new Refusal(404, "not-found");
  if (extra[0].erased) throw new Refusal(410, "erased");
  return { version: extra[0].version, letter: await unlock(env, user.id, id, extra[0]) };
}

/** `version` is the one the page started from, 0 for a new letter. It is saved only if that is still the latest. */
export async function putLetter({ request, env, cookies, id }) {
  const { user } = await whoIsAsking(request, env, cookies);
  const { version, letter: sent } = await readJson(request, MOST_BYTES);
  const letter = readLetter(sent);
  if (letter?.id !== id || !Number.isInteger(version) || version < 0) throw new Refusal(400, "bad-request");
  const next = { version: version + 1, ...await lock(env, user.id, letter), updated_at: new Date().toISOString() };
  if (version ? await replace(env, user.id, id, version, next) : await add(env, user.id, id, next)) return { version: next.version };

  const [now] = await table(env, "GET", `${row(user.id, id)}&select=erased`);
  if (!now) throw new Refusal(404, "not-found");
  throw now.erased ? new Refusal(410, "erased") : new Refusal(409, "newer");
}

/** One step in the database, so two devices can't both succeed. */
async function replace(env, userId, id, version, next) {
  const changed = await table(env, "PATCH", `${row(userId, id)}&version=eq.${version}&erased=is.false&select=version`,
    { body: next, prefer: "return=representation" });
  return changed.length === 1;
}

async function add(env, userId, id, next) {
  const isFull = async (most, filter = "") =>
    (await table(env, "GET", `letters?user_id=eq.${userId}${filter}&select=id&order=id&limit=1&offset=${most - 1}`)).length > 0;
  const full = await Promise.all([isFull(MOST_LETTERS, "&erased=is.false"), isFull(MOST_ROWS)]);
  if (full.includes(true)) throw new Refusal(409, "too-many");
  try {
    await table(env, "POST", "letters", { body: { user_id: userId, id, ...next }, prefer: "return=minimal" });
    return true;
  } catch (error) {
    if (error.code === ALREADY_THERE) return false;
    throw error;
  }
}

/** Delete for ever: the contents go, the ID stays. */
export async function eraseLetter({ request, env, cookies, id }) {
  const { user } = await whoIsAsking(request, env, cookies);
  await table(env, "PATCH", row(user.id, id),
    { body: { erased: true, encrypted_letter: null, iv: null, updated_at: new Date().toISOString() }, prefer: "return=minimal" });
  return { erased: true };
}
