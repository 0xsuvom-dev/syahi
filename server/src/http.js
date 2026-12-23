// Small shared pieces for reading requests and answering them.

/** An answer the page knows how to explain to the user. */
export class Refusal extends Error {
  constructor(status, code, retryAfter = null) {
    super(code);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export async function readBody(request, limit) {
  const declared = request.headers.get("Content-Length");
  if (declared === null) throw new Refusal(411, "bad-request");
  if (Number(declared) > limit) throw new Refusal(413, "too-large");
  const body = await request.arrayBuffer();
  if (body.byteLength > limit) throw new Refusal(413, "too-large");
  return body;
}

/** Always an object, so a missing field is simply undefined. */
export async function readJson(request, limit) {
  const body = await readBody(request, limit);
  try {
    return Object(JSON.parse(new TextDecoder().decode(body)));
  } catch {
    throw new Refusal(400, "bad-request");
  }
}
