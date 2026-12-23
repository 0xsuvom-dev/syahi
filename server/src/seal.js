// Encryption with AES-256-GCM. `secret` is 32 bytes in base64. `label` says what the bytes are and whose,
// and must be the same when opening, so a row copied to another user or letter can't be opened.

const toBase64 = (bytes) => {
  let text = "";
  for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte);
  return btoa(text);
};
const fromBase64 = (text) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
const about = (label, iv) => ({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(label) });

async function secretKey(secret) {
  const bytes = fromBase64(secret ?? "");
  if (bytes.length !== 32) throw new Error("A secret must be 32 bytes in base64");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(secret, label, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12)); // fresh every time
  const sealed = await crypto.subtle.encrypt(about(label, iv), await secretKey(secret), bytes);
  return { sealed: toBase64(sealed), iv: toBase64(iv) };
}

export const unseal = async (secret, label, { sealed, iv }) =>
  crypto.subtle.decrypt(about(label, fromBase64(iv)), await secretKey(secret), fromBase64(sealed));
