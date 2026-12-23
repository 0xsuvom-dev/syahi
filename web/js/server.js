// Requests to Syahi's own server. No key is needed or known here.

const TIMEOUTS = { transcribe: 60_000, write: 25_000, edit: 25_000 }; // uploading 5 minutes of sound can be slow

export class ServerError extends Error {
  constructor(code, wait) {
    super(code);
    this.code = code;
    this.wait = wait;
  }
}

/** A random ID for the daily limit. It says nothing about who you are. */
function deviceId() {
  let id = localStorage.getItem("syahi.device");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("syahi.device", id);
  }
  return id;
}

async function post(job, body, signal) {
  let response;
  let reply;
  try {
    response = await fetch(`/api/${job}`, {
      method: "POST",
      headers: { "X-Device": deviceId() },
      body,
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUTS[job])]),
    });
    reply = await response.json();
  } catch {
    throw new ServerError(navigator.onLine ? "failed" : "offline");
  }
  if (!response.ok) {
    // While testing, the server is on this Mac and answers even when the internet is off.
    const offline = reply.error === "failed" && !navigator.onLine;
    throw new ServerError(offline ? "offline" : reply.error, reply.retryAfter);
  }
  return reply;
}

export const transcribe = (wav, signal) => post("transcribe", wav, signal);
export const write = (transcript, signal) => post("write", JSON.stringify({ transcript }), signal);

export function edit({ title, nodes, edges }, transcript, previous, signal) {
  return post("edit", JSON.stringify({ chart: { title, nodes, edges }, transcript, previous }), signal);
}
