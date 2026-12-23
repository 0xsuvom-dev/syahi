// Requests to Groq. This is the only file that touches the key.

import { COMPOSE_PROMPT, COMPOSE_SCHEMA, SPEECH_PROMPT } from "./contracts.js";

const GROQ_URL = "https://api.groq.com/openai/v1";
const SPEECH_MODEL = "whisper-large-v3";
const WRITER_MODEL = "openai/gpt-oss-20b";
const TIMEOUT = 20_000;
const LONG_WAIT = 120; // seconds; a longer wait means Groq's daily limit is used up

export class GroqError extends Error {
  /** code: "busy", "total-limit", "trouble" or "failed" */
  constructor(code, retryAfter = null) {
    super(code);
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

async function send(env, path, options) {
  if (!env.GROQ_API_KEY) {
    console.error("GROQ_API_KEY is not set");
    throw new GroqError("trouble");
  }
  let response;
  try {
    response = await fetch((env.GROQ_URL ?? GROQ_URL) + path, {
      ...options,
      method: "POST",
      headers: { ...options.headers, Authorization: `Bearer ${env.GROQ_API_KEY}` },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (response.ok) return await response.json();
  } catch (error) {
    console.error("Groq request failed:", error?.name);
    throw new GroqError("failed");
  }

  // Log the status only. Groq's error text can repeat what the user said.
  console.error("Groq answered with status", response.status);
  if (response.status === 429) {
    const wait = Math.ceil(Number(response.headers.get("retry-after")) || 10);
    throw wait > LONG_WAIT ? new GroqError("total-limit") : new GroqError("busy", wait);
  }
  const keyProblem = response.status === 401 || response.status === 403;
  throw new GroqError(keyProblem ? "trouble" : "failed");
}

export async function transcribe(env, wav) {
  const form = new FormData();
  form.append("file", new Blob([wav], { type: "audio/wav" }), "clip.wav");
  form.append("model", SPEECH_MODEL);
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("temperature", "0");
  form.append("language", "en"); // for Hinglish too: see bench/README.md
  form.append("prompt", SPEECH_PROMPT);
  const reply = await send(env, "/audio/transcriptions", { body: form });
  return { text: reply.text ?? "", words: reply.words ?? [] };
}

export async function write(env, transcript) {
  const reply = await send(env, "/chat/completions", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: WRITER_MODEL,
      temperature: 0,
      reasoning_effort: "low",
      include_reasoning: false,
      max_completion_tokens: 4096,
      messages: [
        { role: "system", content: COMPOSE_PROMPT },
        { role: "user", content: transcript },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "pieces", strict: true, schema: COMPOSE_SCHEMA },
      },
    }),
  });
  try {
    const choice = reply.choices[0];
    if (choice.finish_reason === "length") throw new Error("cut off");
    return JSON.parse(choice.message.content).pieces;
  } catch {
    throw new GroqError("failed");
  }
}
