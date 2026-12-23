// What "/" shows: the writing page to people who are signed in, the front page to everyone else.

import { readCookie } from "./session.js";

/** Only looks for a session. If it has ended, the writing page finds out and asks for a sign-in. */
export async function handleFront(request, env) {
  const signedIn = readCookie(request, "access") || readCookie(request, "refresh");
  const page = await env.ASSETS.fetch(signedIn ? new Request(new URL("/write", request.url), request) : request);
  const headers = new Headers(page.headers);
  headers.set("Cache-Control", "private, no-cache"); // the same address has two answers, so always ask
  headers.set("Vary", "Cookie");
  return new Response(page.body, { status: page.status, headers });
}

/** On an unprotected connection, passwords could be read on the way and the microphone is blocked. */
export function toHttps(request) {
  const url = new URL(request.url);
  if (url.protocol === "https:" || url.hostname === "localhost") return null;
  url.protocol = "https:";
  return new Response(null, { status: 308, headers: { Location: url.href } });
}
