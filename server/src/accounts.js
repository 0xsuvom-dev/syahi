// Signing up, in and out, resetting a password, the Groq key and deleting an account.
// Nothing here says whether an email address has an account. Never log an address, password or token.

import { checkKey } from "./groq.js";
import { readJson, Refusal } from "./http.js";
import { findKey, removeKey, saveKey } from "./keys.js";
import { noCookies, sessionCookies, whoIsAsking } from "./session.js";
import { supabase, SupabaseError, visitor } from "./supabase.js";

const MOST_BYTES = 10_000;
const SHORTEST_PASSWORD = 10; // characters
const LONGEST_PASSWORD = 72; // bytes; bcrypt ignores the rest

function readEmail(email) {
  if (typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new Refusal(400, "bad-email");
  return email.trim();
}

function readNewPassword(password) {
  if (typeof password !== "string" || [...password].length < SHORTEST_PASSWORD) throw new Refusal(400, "short-password");
  if (new TextEncoder().encode(password).length > LONGEST_PASSWORD) throw new Refusal(400, "long-password");
  return password;
}

/** Turn Supabase's refusals into ours. `codes` maps its error codes; anything else is passed on. */
async function refuseAs(codes, action) {
  try {
    return await action();
  } catch (error) {
    if (!(error instanceof SupabaseError)) throw error;
    if (Object.hasOwn(codes, error.code)) throw new Refusal(400, codes[error.code]);
    if (error.status === 429) throw new Refusal(429, "too-many-tries");
    throw error;
  }
}

/**
 * Ask Supabase to send an email. A limit on emails is only noted in the server's window, because
 * telling the visitor would show that the address has an account.
 */
async function sendEmail(action) {
  try {
    return await action();
  } catch (error) {
    if (error.code !== "over_email_send_rate_limit") throw error;
    console.warn("Supabase's limit on emails is reached, so no email was sent.");
    return null;
  }
}

const back = (request, page) => `redirect_to=${encodeURIComponent(new URL(page, request.url))}`;
const NOT_SENT = { email_address_not_authorized: "email-not-allowed", email_address_invalid: "bad-email", validation_failed: "bad-email" };

export async function signUp({ request, env }) {
  const { email, password } = await readJson(request, MOST_BYTES);
  const body = { email: readEmail(email), password: readNewPassword(password) };
  const made = await refuseAs({ ...NOT_SENT, weak_password: "weak-password", signup_disabled: "signup-closed" }, () =>
    sendEmail(() => supabase(env, "POST", `/auth/v1/signup?${back(request, "/signin?link=confirm")}`, { body, ip: visitor(request) })));
  if (made?.access_token) { // never let an unconfirmed address in
    console.error("Turn on \"Confirm email\" in Supabase: Authentication, Sign In / Providers, Email.");
    throw new Refusal(500, "trouble");
  }
  return { sent: true };
}

export async function sendAgain({ request, env }) {
  const { email } = await readJson(request, MOST_BYTES);
  const body = { type: "signup", email: readEmail(email) };
  await refuseAs(NOT_SENT, () =>
    sendEmail(() => supabase(env, "POST", `/auth/v1/resend?${back(request, "/signin?link=confirm")}`, { body, ip: visitor(request) })));
  return { sent: true };
}

export async function forgotPassword({ request, env }) {
  const { email } = await readJson(request, MOST_BYTES);
  const body = { email: readEmail(email) };
  await refuseAs(NOT_SENT, () =>
    sendEmail(() => supabase(env, "POST", `/auth/v1/recover?${back(request, "/signin?link=reset")}`, { body, ip: visitor(request) })));
  return { sent: true };
}

/** `password` proves who it is. Returns Supabase's tokens. */
function checkPassword(request, env, email, password) {
  if (typeof password !== "string" || !password || password.length > 1000) throw new Refusal(400, "wrong-password");
  return refuseAs({ invalid_credentials: "wrong-password", validation_failed: "wrong-password", user_banned: "wrong-password",
    email_not_confirmed: "not-confirmed" }, () =>
    supabase(env, "POST", "/auth/v1/token?grant_type=password", { body: { email, password }, ip: visitor(request) }));
}

export async function signIn({ request, env, cookies }) {
  const { email, password } = await readJson(request, MOST_BYTES);
  const tokens = await checkPassword(request, env, readEmail(email), password);
  cookies.push(...sessionCookies(new URL(request.url), tokens));
  return { id: tokens.user.id, connected: Boolean(await findKey(env, tokens.user.id)) };
}

const endSession = (env, token, scope) => supabase(env, "POST", `/auth/v1/logout?scope=${scope}`, { token });

export async function signOut({ request, env, cookies }) {
  const { everywhere } = await readJson(request, MOST_BYTES);
  try {
    const { token } = await whoIsAsking(request, env, cookies);
    await endSession(env, token, everywhere ? "global" : "local");
  } catch (error) {
    if (everywhere) throw error; // the user must know if other browsers are still signed in
  }
  cookies.push(...noCookies(new URL(request.url)));
  return { signedOut: true };
}

/** The link in the email already confirmed the address. It also opened a session, which nobody needs. */
export async function confirmed({ request, env }) {
  const { token } = await readJson(request, MOST_BYTES);
  if (typeof token === "string" && token) await endSession(env, token, "local").catch(() => {});
  return { confirmed: true };
}

export async function resetPassword({ request, env, cookies }) {
  const { token, password } = await readJson(request, MOST_BYTES);
  if (typeof token !== "string" || !token) throw new Refusal(400, "link-expired");
  const body = { password: readNewPassword(password) };
  try {
    await refuseAs({ same_password: "same-password", weak_password: "weak-password" }, () =>
      supabase(env, "PUT", "/auth/v1/user", { body, token }));
  } catch (error) {
    if (error instanceof SupabaseError && error.status) throw new Refusal(400, "link-expired");
    throw error;
  }
  await endSession(env, token, "global"); // whoever knew the old password is out too
  cookies.push(...noCookies(new URL(request.url)));
  return { changed: true };
}

export async function me({ request, env, cookies, usage }) {
  const { user, extra: key } = await whoIsAsking(request, env, cookies, (id) => findKey(env, id));
  return { ...user, key: key && { last4: key.last4 }, today: await usage.used("speech", user.id) };
}

export async function connectKey({ request, env, cookies }) {
  const { user } = await whoIsAsking(request, env, cookies);
  const { key } = await readJson(request, MOST_BYTES);
  if (typeof key !== "string" || !/^gsk_[A-Za-z0-9]{20,200}$/.test(key.trim())) throw new Refusal(400, "not-a-key");
  await checkKey(env, key.trim());
  return { last4: await saveKey(env, user.id, key.trim()) };
}

export async function disconnectKey({ request, env, cookies }) {
  const { user } = await whoIsAsking(request, env, cookies);
  await removeKey(env, user.id);
  return { removed: true };
}

export async function deleteAccount({ request, env, cookies, usage }) {
  const { user } = await whoIsAsking(request, env, cookies);
  const { password } = await readJson(request, MOST_BYTES);
  await checkPassword(request, env, user.email, password);
  await removeKey(env, user.id); // first, so a token that is still valid can do nothing
  await supabase(env, "DELETE", `/auth/v1/admin/users/${user.id}`, { body: { should_soft_delete: false } });
  await usage.forget(user.id);
  cookies.push(...noCookies(new URL(request.url)));
  return { deleted: true };
}
