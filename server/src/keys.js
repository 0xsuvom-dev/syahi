// Each user's Groq key. It is encrypted before it leaves this server and decrypted only to be used.

import { seal, unseal } from "./seal.js";
import { table } from "./supabase.js";

const label = (userId) => `syahi groq key ${userId}`;

export async function encryptKey(env, userId, key) {
  const { sealed, iv } = await seal(env.KEY_SECRET, label(userId), new TextEncoder().encode(key));
  return { encrypted_key: sealed, iv };
}

export async function decryptKey(env, userId, { encrypted_key, iv }) {
  return new TextDecoder().decode(await unseal(env.KEY_SECRET, label(userId), { sealed: encrypted_key, iv }));
}

/** The user's row, or null. */
export async function findKey(env, userId) {
  const rows = await table(env, "GET", `groq_keys?user_id=eq.${userId}&select=encrypted_key,iv,last4`);
  return rows[0] ?? null;
}

export async function saveKey(env, userId, key) {
  const row = { user_id: userId, ...await encryptKey(env, userId, key), last4: key.slice(-4), connected_at: new Date().toISOString() };
  await table(env, "POST", "groq_keys?on_conflict=user_id", { body: row, prefer: "resolution=merge-duplicates,return=minimal" });
  return row.last4;
}

export const removeKey = (env, userId) =>
  table(env, "DELETE", `groq_keys?user_id=eq.${userId}`, { prefer: "return=minimal" });
