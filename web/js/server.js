// Requests to Syahi's own server. A Groq key passes through here once, when it is connected, and is
// never kept. The session is in cookies that no script can read.

const TIMEOUTS = { "/api/transcribe": 60_000 }; // uploading 5 minutes of sound can be slow
const TIMEOUT = 25_000;

export class ServerError extends Error {
  constructor(code, wait) {
    super(code);
    this.code = code;
    this.wait = wait;
  }
}

let account = null;
/** Every request then says which account this tab shows, in case another tab has changed it. */
export const useAccount = (id) => { account = id; };

async function ask(method, path, body, signal) {
  const content = body === undefined || body instanceof ArrayBuffer ? body : JSON.stringify(body);
  const limit = AbortSignal.timeout(TIMEOUTS[path] ?? TIMEOUT);
  let response;
  let reply;
  try {
    response = await fetch(path, {
      method,
      headers: account ? { "X-Account": account } : {},
      body: content,
      // Lets a letter finish on its way when the tab closes. Browsers allow this for small ones only.
      keepalive: Boolean(globalThis.document?.hidden) && typeof content === "string" && content.length < 20_000,
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
    reply = await response.json();
  } catch {
    throw new ServerError(navigator.onLine ? "failed" : "offline");
  }
  if (!response.ok) {
    // While testing, the server is on this Mac and answers even when the internet is off.
    const offline = ["failed", "accounts-down"].includes(reply.error) && !navigator.onLine;
    throw new ServerError(offline ? "offline" : reply.error, reply.retryAfter);
  }
  return reply;
}

// The AI

export const transcribe = (wav, signal) => ask("POST", "/api/transcribe", wav, signal);
export const write = (transcript, signal) => ask("POST", "/api/write", { transcript }, signal);
export const edit = ({ title, nodes, edges }, transcript, previous, signal) =>
  ask("POST", "/api/edit", { chart: { title, nodes, edges }, transcript, previous }, signal);

// Letters in the account

export const listLetters = () => ask("GET", "/api/letters");
export const getLetter = (id) => ask("GET", `/api/letters/${id}`);
export const putLetter = (id, letter, version) => ask("PUT", `/api/letters/${id}`, { version, letter });
export const eraseLetter = (id) => ask("DELETE", `/api/letters/${id}`);

// The account

export const me = () => ask("GET", "/api/me");
export const signUp = (email, password) => ask("POST", "/auth/signup", { email, password });
export const sendAgain = (email) => ask("POST", "/auth/again", { email });
export const signIn = (email, password) => ask("POST", "/auth/signin", { email, password });
export const signOut = (everywhere) => ask("POST", "/auth/signout", { everywhere });
export const confirmed = (token) => ask("POST", "/auth/confirm", { token });
export const forgotPassword = (email) => ask("POST", "/auth/forgot", { email });
export const resetPassword = (token, password) => ask("POST", "/auth/reset", { token, password });
export const connectKey = (key) => ask("PUT", "/api/key", { key });
export const removeKey = () => ask("DELETE", "/api/key");
export const deleteAccount = (password) => ask("DELETE", "/api/me", { password });
