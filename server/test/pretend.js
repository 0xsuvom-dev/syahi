// A pretend Supabase and Groq for tests. They follow the documented behaviour that Syahi depends on.

import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

export const SECRET = "sb_secret_pretend_supabase_key";
export const PUBLIC = "sb_publishable_pretend";
export const GOOD_KEY = "gsk_goodKeyForTestsOnly0123456789abcdef";
export const LIMITED_KEY = "gsk_cannotUseWhisperTestsOnly0123456789";

const json = (body, status = 200, headers) => Response.json(body, { status, headers });
const refuse = (status, error_code) => json({ code: status, error_code, msg: "private: do not log" }, status);

export function createSupabase({ life = 3600 } = {}) {
  const users = new Map(); // email -> { id, email, password, confirmed }
  const sessions = new Map(); // session id -> { user, refresh, spent: Set }
  const rows = new Map(); // user id -> groq_keys row
  const letters = []; // rows of the letters table
  const world = { users, sessions, rows, letters, emails: [], ips: [], life, down: false, lettersDown: false, limited: false, emailsLeft: 99 };

  const base64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const access = (user, session) => `${base64({ alg: "ES256" })}.${base64({ sub: user.id, email: user.email, session_id: session,
    exp: Math.floor(Date.now() / 1000) + world.life })}.signature-of-${session}`;
  const about = ({ id, email }) => ({ id, email });
  const open = (user) => {
    const id = randomUUID();
    sessions.set(id, { user, refresh: `refresh-${randomUUID()}`, spent: new Set() });
    return tokens(id);
  };
  const tokens = (id) => {
    const { user, refresh } = sessions.get(id);
    return { access_token: access(user, id), refresh_token: refresh, token_type: "bearer", user: about(user) };
  };
  /** The session of a real, current token. A changed token has the wrong signature. */
  const sessionOf = (request) => {
    const token = request.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
    const [, body, signature] = token.split(".");
    const id = signature?.replace("signature-of-", "");
    const session = sessions.get(id);
    if (!session) return null;
    const claims = JSON.parse(Buffer.from(body, "base64url"));
    return claims.sub === session.user.id && claims.exp > Date.now() / 1000 ? { id, ...session } : null;
  };
  const endAll = (user, except) => {
    for (const [id, session] of sessions) if (session.user === user && id !== except) sessions.delete(id);
  };
  const email = (user, type, page) => {
    if (!world.emailsLeft) return refuse(429, "over_email_send_rate_limit");
    world.emailsLeft--;
    world.emails.push({ to: user.email, type, user, page, used: false });
    return null;
  };

  /** Follow the link in an email, as a browser would. Returns where Supabase sends the reader. */
  world.follow = (sent) => {
    if (sent.used || sent.expired) {
      return `${sent.page}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`;
    }
    sent.used = true;
    sent.user.confirmed = true;
    const { access_token, refresh_token } = open(sent.user);
    return `${sent.page}#access_token=${access_token}&expires_in=3600&refresh_token=${refresh_token}&token_type=bearer&type=${sent.type}`;
  };

  world.answer = async (request) => {
    if (world.down) return new Response("<html>paused</html>", { status: 540 });
    const url = new URL(request.url);
    const apikey = request.headers.get("apikey");
    if (![SECRET, PUBLIC].includes(apikey)) return json({ message: "Invalid API key" }, 401);
    const body = await request.json().catch(() => ({}));
    if (request.headers.get("Sb-Forwarded-For")) world.ips.push(request.headers.get("Sb-Forwarded-For"));
    const page = url.searchParams.get("redirect_to");
    const route = `${request.method} ${url.pathname}`;

    if (url.pathname === "/rest/v1/groq_keys") {
      if (apikey !== SECRET) return json({ code: "42501", message: "permission denied for table groq_keys" }, 401);
      const id = url.searchParams.get("user_id")?.replace("eq.", "");
      if (request.method === "GET") return json(rows.has(id) ? [rows.get(id)] : []);
      if (request.method === "POST") rows.set(body.user_id, body);
      if (request.method === "DELETE") rows.delete(id);
      return new Response(null, { status: request.method === "POST" ? 201 : 204 });
    }
    if (url.pathname === "/rest/v1/letters") {
      if (apikey !== SECRET) return json({ code: "42501", message: "permission denied for table letters" }, 401);
      if (world.lettersDown) return new Response("broken", { status: 500 });
      return lettersTable(letters, request.method, url.searchParams, body);
    }
    if (world.limited && /token|signup|recover|resend/.test(url.pathname)) return refuse(429, "over_request_rate_limit");

    if (route === "POST /auth/v1/signup") {
      const known = users.get(body.email.toLowerCase());
      if (known?.confirmed) return json({ id: randomUUID(), email: body.email }); // doesn't say the address is taken
      const user = known ?? { id: randomUUID(), email: body.email.toLowerCase(), password: body.password, confirmed: false };
      const problem = email(user, "signup", page);
      if (!problem) users.set(user.email, user);
      return problem ?? json(about(user));
    }
    if (route === "POST /auth/v1/resend" || route === "POST /auth/v1/recover") {
      const user = users.get(body.email.toLowerCase());
      const recovery = route.endsWith("recover");
      return (user && user.confirmed === recovery && email(user, recovery ? "recovery" : "signup", page)) || json({});
    }
    if (route === "POST /auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      const user = users.get(String(body.email).toLowerCase());
      if (!user || user.password !== body.password) return refuse(400, "invalid_credentials");
      if (!user.confirmed) return refuse(400, "email_not_confirmed");
      return json(open(user));
    }
    if (route === "POST /auth/v1/token") {
      for (const [id, session] of sessions) {
        if (session.refresh !== body.refresh_token) continue;
        session.refresh = `refresh-${randomUUID()}`; // each one works once
        return json(tokens(id));
      }
      return refuse(400, "refresh_token_not_found");
    }
    if (request.method === "DELETE" && url.pathname.startsWith("/auth/v1/admin/users/")) {
      if (apikey !== SECRET || request.headers.has("Authorization")) return refuse(403, "not_admin");
      const user = [...users.values()].find(({ id }) => id === url.pathname.split("/").pop());
      if (!user) return refuse(404, "user_not_found");
      users.delete(user.email);
      rows.delete(user.id);
      for (let i = letters.length - 1; i >= 0; i--) if (letters[i].user_id === user.id) letters.splice(i, 1);
      endAll(user);
      return json({});
    }
    const session = sessionOf(request);
    if (!session) return refuse(403, request.headers.has("Authorization") ? "bad_jwt" : "no_authorization");
    if (route === "GET /auth/v1/user") return json(about(session.user));
    if (route === "PUT /auth/v1/user") {
      if (session.user.password === body.password) return refuse(422, "same_password");
      session.user.password = body.password;
      endAll(session.user, session.id);
      return json(about(session.user));
    }
    if (route === "POST /auth/v1/logout") {
      if (url.searchParams.get("scope") === "global") endAll(session.user);
      else sessions.delete(session.id);
      return new Response(null, { status: 204 });
    }
    return refuse(404, "unknown");
  };
  return world;
}

/** The few things PostgREST does that the letters need. */
function lettersTable(letters, method, query, body) {
  if (method === "POST") {
    if (letters.some((row) => row.user_id === body.user_id && row.id === body.id)) return json({ code: "23505", message: "duplicate key" }, 409);
    letters.push({ erased: false, ...body });
    return new Response(null, { status: 201 });
  }
  const filters = [...query].filter(([name]) => !["select", "order", "limit", "offset"].includes(name));
  if (!query.has("user_id")) return json({ code: "TEST", message: "a request for everybody's letters" }, 400);
  let found = letters.filter((row) => filters.every(([name, wanted]) => String(row[name]) === wanted.replace(/^(eq|is)\./, "")));
  if (method === "PATCH") for (const row of found) Object.assign(row, body);
  if (query.get("order")?.startsWith("updated_at")) found.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const from = Number(query.get("offset") ?? 0);
  found = found.slice(from, from + Math.min(1000, Number(query.get("limit") ?? 1000)));
  const names = query.get("select")?.split(",");
  return json(found.map((row) => (names ? Object.fromEntries(names.map((name) => [name, row[name]])) : row)));
}

/** Groq's list of models, which is how a key is tested. */
export function groqModels(request) {
  const key = request.headers.get("Authorization")?.replace("Bearer ", "");
  if (key === LIMITED_KEY) return json({ data: [{ id: "openai/gpt-oss-20b" }] });
  if (key !== GOOD_KEY) return json({ error: { message: `Invalid API Key: ${key}` } }, 401);
  return json({ data: [{ id: "whisper-large-v3" }, { id: "openai/gpt-oss-20b" }] });
}

/** Put one of these on a real address, for the checks in Chrome. */
export async function listen(answer) {
  const server = createServer(async (incoming, outgoing) => {
    const chunks = [];
    for await (const chunk of incoming) chunks.push(chunk);
    const reply = await answer(new Request(`http://localhost${incoming.url}`, {
      method: incoming.method, headers: incoming.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
    outgoing.writeHead(reply.status, Object.fromEntries(reply.headers));
    outgoing.end(Buffer.from(await reply.arrayBuffer()));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/** A confirmed user, ready to sign in. */
export function addUser(world, email, password = "a good password") {
  const user = { id: randomUUID(), email, password, confirmed: true };
  world.users.set(email, user);
  return user;
}
