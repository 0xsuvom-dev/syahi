// Requests to Supabase, for accounts and the table of encrypted keys. The secret key used here
// passes every access rule, so it stays in this file and is never logged.

const TIMEOUT = 10_000;

/** The visitor's address, which Cloudflare sets and a visitor can't fake. */
export function visitor(request) {
  const ip = request.headers.get("CF-Connecting-IP");
  return ip && !/^(127\.|::1$)/.test(ip) ? ip : undefined;
}

export class SupabaseError extends Error {
  /** `status` is 0 when Supabase did not answer, which also happens when a free project is paused. */
  constructor(status, code = "") {
    super(code);
    this.status = status;
    this.code = code;
  }
}

/** `token` is a user's own token; without it the request is made as Syahi itself. */
export async function supabase(env, method, path, { body, token, ip, prefer } = {}) {
  const headers = { apikey: env.SUPABASE_SECRET_KEY, "User-Agent": "syahi-server" };
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  if (ip) headers["Sb-Forwarded-For"] = ip; // so attempt limits count visitors, not our server
  if (prefer) headers.Prefer = prefer;

  let response;
  let text;
  try {
    response = await fetch(env.SUPABASE_URL + path, {
      method, headers, redirect: "manual", // never carry the key to another address
      body: body && JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT),
    });
    text = await response.text();
  } catch (error) {
    console.error("Supabase didn't answer:", error?.name);
    throw new SupabaseError(0);
  }
  let reply = null;
  try {
    reply = text ? JSON.parse(text) : null;
  } catch { /* an error page, handled below by its status */ }
  if (response.ok) return reply;
  const code = String(reply?.error_code ?? reply?.code ?? "").replace(/[^\w-]/g, "").slice(0, 60);
  if (response.status >= 500 || !reply) {
    console.error("Supabase answered with status", response.status, code);
    throw new SupabaseError(0, code);
  }
  throw new SupabaseError(response.status, code);
}

/** A request to one of our tables. A refusal means a mistake in the setup, not a user who is signed out. */
export async function table(env, method, query, options) {
  try {
    return await supabase(env, method, `/rest/v1/${query}`, options);
  } catch (error) {
    if (!(error instanceof SupabaseError) || !error.status || error.code === ALREADY_THERE) throw error;
    console.error("A table refused:", query.split("?")[0], error.status, error.code);
    throw new SupabaseError(0, error.code);
  }
}
export const ALREADY_THERE = "23505"; // Postgres: a row with this key exists
