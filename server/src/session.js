// Who is asking. Supabase's two tokens live in cookies that no script in the page can read.

import { Refusal } from "./http.js";
import { supabase, SupabaseError, visitor } from "./supabase.js";

const KEEP = 60 * 24 * 60 * 60; // seconds a browser stays signed in without a visit
const EARLY = 60; // renew this many seconds before the access token runs out
const USER_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Safari refuses secure cookies on http://localhost, so testing there uses plain ones. */
function cookieStyle(url) {
  const testing = url.protocol === "http:" && url.hostname === "localhost";
  return { prefix: testing ? "syahi-" : "__Host-", secure: testing ? "" : " Secure;" };
}

function cookie(url, name, value, age) {
  const { prefix, secure } = cookieStyle(url);
  return `${prefix}${name}=${value}; Path=/; Max-Age=${age}; HttpOnly;${secure} SameSite=Lax`;
}

export const sessionCookies = (url, tokens) =>
  [cookie(url, "access", tokens.access_token, KEEP), cookie(url, "refresh", tokens.refresh_token, KEEP)];
export const noCookies = (url) => [cookie(url, "access", "", 0), cookie(url, "refresh", "", 0)];

export function readCookie(request, name) {
  const wanted = `${cookieStyle(new URL(request.url)).prefix}${name}=`;
  const found = (request.headers.get("Cookie") ?? "").split("; ").find((each) => each.startsWith(wanted));
  return found?.slice(wanted.length) || null;
}

/** What a token says about itself. Not proof of anything until Supabase has confirmed it. */
function readToken(token) {
  try {
    const { sub, exp } = JSON.parse(atob(token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/")));
    return USER_ID.test(sub) && Number.isFinite(exp) ? { id: sub, exp } : null;
  } catch {
    return null;
  }
}

/**
 * Check the session and do `meanwhile(id)` at the same time, to save a round trip. `meanwhile` must
 * not have any effect, because the ID isn't confirmed yet. Returns { user, token, extra }.
 * New cookies are added to `cookies` whenever they change.
 */
export async function whoIsAsking(request, env, cookies, meanwhile = async () => null) {
  const url = new URL(request.url);
  const signedOut = () => {
    cookies.push(...noCookies(url));
    return new Refusal(401, "signed-out");
  };
  let token = readCookie(request, "access");
  let claims = token && readToken(token);
  try {
    if (!claims || claims.exp < Date.now() / 1000 + EARLY) {
      const refresh = readCookie(request, "refresh");
      if (!refresh) throw signedOut();
      const tokens = await supabase(env, "POST", "/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: refresh }, ip: visitor(request) });
      cookies.push(...sessionCookies(url, tokens));
      token = tokens.access_token;
      claims = readToken(token);
      if (!claims) throw signedOut();
    }
    const [user, extra] = await Promise.all([
      supabase(env, "GET", "/auth/v1/user", { token }), // also catches sessions that were ended elsewhere
      meanwhile(claims.id).then((value) => ({ value }), (error) => ({ error })),
    ]);
    if (user.id !== claims.id) throw signedOut();
    const shown = request.headers.get("X-Account"); // the account the tab is showing
    if (shown && shown !== user.id) throw new Refusal(409, "other-account");
    if (extra.error) throw extra.error;
    return { user: { id: user.id, email: user.email }, token, extra: extra.value };
  } catch (error) {
    if (error instanceof SupabaseError && [400, 401, 403, 404].includes(error.status)) throw signedOut();
    throw error;
  }
}
