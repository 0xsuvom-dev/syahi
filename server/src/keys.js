// Each user's Groq key. It is encrypted before it leaves this server and decrypted only to be used.

import { SupabaseError, supabase } from "./supabase.js";

const TABLE = "/rest/v1/groq_keys";
const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (text) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

async function secretKey(env) {
  const bytes = fromBase64(env.KEY_SECRET ?? "");
  if (bytes.length !== 32) throw new Error("KEY_SECRET must be 32 bytes in base64");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** Ties the result to one user, so a row copied to another user can't be opened. */
const settings = (iv, userId) =>
  ({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(`syahi groq key ${userId}`) });

export async function encryptKey(env, userId, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(settings(iv, userId), await secretKey(env), new TextEncoder().encode(key));
  return { encrypted_key: toBase64(sealed), iv: toBase64(iv) };
}

export async function decryptKey(env, userId, { encrypted_key, iv }) {
  const opened = await crypto.subtle.decrypt(settings(fromBase64(iv), userId), await secretKey(env), fromBase64(encrypted_key));
  return new TextDecoder().decode(opened);
}

/** A refusal by the table is a mistake in the setup, not a user who is signed out. */
async function table(env, method, query, options) {
  try {
    return await supabase(env, method, TABLE + query, options);
  } catch (error) {
    if (error instanceof SupabaseError && error.status) {
      console.error("The groq_keys table refused:", error.status, error.code);
      throw new SupabaseError(0, error.code);
    }
    throw error;
  }
}

/** The user's row, or null. */
export async function findKey(env, userId) {
  const rows = await table(env, "GET", `?user_id=eq.${userId}&select=encrypted_key,iv,last4`);
  return rows[0] ?? null;
}

export async function saveKey(env, userId, key) {
  const row = { user_id: userId, ...await encryptKey(env, userId, key), last4: key.slice(-4), connected_at: new Date().toISOString() };
  await table(env, "POST", "?on_conflict=user_id", { body: row, prefer: "resolution=merge-duplicates,return=minimal" });
  return row.last4;
}

export const removeKey = (env, userId) =>
  table(env, "DELETE", `?user_id=eq.${userId}`, { prefer: "return=minimal" });
