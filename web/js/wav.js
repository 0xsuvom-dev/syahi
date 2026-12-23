// Sound helpers. Samples are numbers from -1 to 1.

export const WAV_RATE = 16_000;

/** Pack 16 kHz mono samples into a 16-bit WAV file. */
export function encodeWav(samples) {
  const HEADER = 44;
  const view = new DataView(new ArrayBuffer(HEADER + samples.length * 2));
  const text = (at, value) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); // size of the format block
  view.setUint16(20, 1, true); // plain PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, WAV_RATE, true);
  view.setUint32(28, WAV_RATE * 2, true); // bytes per second
  view.setUint16(32, 2, true); // bytes per sample
  view.setUint16(34, 16, true); // bits per sample
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => {
    const clipped = Math.max(-1, Math.min(1, sample));
    view.setInt16(HEADER + i * 2, Math.round(clipped * 32_767), true);
  });
  return view.buffer;
}

const SPEECH_LEVEL = 10 ** (-45 / 20); // -45 dB; a quiet room is about -60, talking about -25
const SPEECH_TIME = 0.2; // seconds

/** Where the capsule's needle points: 0 for a quiet room (-60 dB), 1 for a shout (-10 dB). */
export function meterLevel(samples) {
  const power = samples.reduce((sum, value) => sum + value ** 2, 0) / (samples.length || 1);
  return Math.max(0, Math.min(1, (10 * Math.log10(power + 1e-10) + 60) / 50));
}

/** True if at least 0.2 s is as loud as speech. Whisper can invent words for silence. */
export function hasSpeech(samples) {
  const size = WAV_RATE / 50; // 20 ms
  let loud = 0;
  for (let start = 0; start + size <= samples.length; start += size) {
    let sum = 0;
    for (let i = start; i < start + size; i++) sum += samples[i] ** 2;
    if (Math.sqrt(sum / size) >= SPEECH_LEVEL) loud++;
  }
  return loud / 50 >= SPEECH_TIME;
}
