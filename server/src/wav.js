/** Length in seconds of the one WAV format the page sends (16 kHz, mono, 16-bit), or null. */
export function wavSeconds(buffer) {
  const HEADER = 44;
  if (buffer.byteLength <= HEADER) return null;
  const view = new DataView(buffer);
  const tag = (at) => String.fromCharCode(...new Uint8Array(buffer, at, 4));
  const expected = tag(0) === "RIFF" && tag(8) === "WAVE" && tag(12) === "fmt " && tag(36) === "data"
    && view.getUint16(20, true) === 1 // plain PCM
    && view.getUint16(22, true) === 1 // mono
    && view.getUint32(24, true) === 16_000
    && view.getUint16(34, true) === 16;
  return expected ? (buffer.byteLength - HEADER) / 32_000 : null;
}
