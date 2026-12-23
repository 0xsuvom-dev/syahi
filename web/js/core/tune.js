// A quiet tune for the sign-in page: soft electric piano, plucked notes, and a typewriter keeping time.
// Written and played by this code. It loops without a seam, because every sound that runs past the end
// of the loop carries on at its start.

import { bellWave, keyWave, spaceWave } from "./sound-waves.js";

const BEAT = 60 / 78; // seconds
const BARS = 8;
export const TUNE_SECONDS = BEAT * 4 * BARS;

// MIDI notes: the bass, then the chord over it
const CHORDS = [
  [38, 57, 61, 64, 66], // D major 9
  [35, 57, 59, 62, 66], // B minor 7
  [43, 55, 59, 62, 66], // G major 7
  [45, 55, 59, 61, 64], // A 9
  [42, 57, 61, 64, 66], // F sharp minor 7
  [35, 57, 59, 62, 66], // B minor 7
  [40, 55, 59, 62, 66], // E minor 9
  [45, 55, 59, 62, 64], // A 9, held back
];
// [bar, beat, note]; half beats swing a little
const MELODY = [
  [0, 1, 78], [0, 2.5, 76], [0, 3, 74], [1, 0.5, 71], [1, 2, 74],
  [2, 1, 78], [2, 1.5, 81], [2, 3, 78], [3, 0.5, 76], [3, 2.5, 73],
  [4, 1, 76], [4, 2.5, 78], [4, 3, 81], [5, 0.5, 83], [5, 2, 78],
  [6, 1, 79], [6, 1.5, 78], [6, 3, 74], [7, 0.5, 76],
];

const pitch = (note) => 440 * 2 ** ((note - 69) / 12);
const swing = (beat) => (beat % 1 ? beat + 0.12 : beat);

/** Every sound in the loop: { kind, time, note, loud, side }, where side runs from -1 (left) to 1. */
export function score() {
  const sounds = [];
  const add = (kind, bar, beat, loud, side, note) => sounds.push({ kind, time: (bar * 4 + swing(beat)) * BEAT, loud, side, note });
  CHORDS.forEach(([bass, ...chord], bar) => {
    add("bass", bar, 0, 0.3, 0, bass);
    add("bass", bar, 2.5, 0.2, 0, bass);
    chord.forEach((note, i) => { // rolled, like a hand coming down
      sounds.push({ kind: "piano", time: (bar * 4) * BEAT + i * 0.028, loud: 0.105, side: (i - 1.5) * 0.3, note });
      if (i) sounds.push({ kind: "piano", time: (bar * 4 + swing(2.5)) * BEAT + i * 0.015, loud: 0.06, side: (i - 1.5) * 0.3, note });
    });
    add("thud", bar, 0, 0.13, 0);
    add("thud", bar, 2, 0.08, 0);
    for (const [beat, loud] of [[1, 0.05], [1.5, 0.02], [3, 0.05], [3.5, 0.028]]) add("key", bar, beat, loud, 0.35);
  });
  for (const [bar, beat, note] of MELODY) add("pluck", bar, beat, 0.12, -0.25, note);
  add("bell", 7, 3, 0.022, 0.5); // the end of the line
  return sounds;
}

const VOICES = { // seconds until it has nearly died away, and its overtones: [times the pitch, how loud, how fast it fades]
  piano: [1.5, [[1, 1, 1], [2, 0.22, 1.8], [3, 0.05, 3]]],
  bass: [0.9, [[1, 1, 1], [2, 0.25, 1.6]]],
  pluck: [0.6, [[1, 1, 1], [3, 0.12, 4], [5.4, 0.05, 9]]],
};

/** Adds one sound to both sides of the loop. */
function play({ kind, time, note, loud, side }, [left, right], rate, random) {
  const length = left.length;
  const start = Math.round(time * rate);
  const [toLeft, toRight] = [loud * Math.sqrt((1 - side) / 2), loud * Math.sqrt((1 + side) / 2)];
  const put = (i, value) => {
    const place = (start + i) % length;
    left[place] += value * toLeft;
    right[place] += value * toRight;
  };
  if (!VOICES[kind]) {
    const wave = { key: keyWave, thud: spaceWave, bell: bellWave }[kind](rate, random);
    wave.forEach((value, i) => put(i, value));
    return;
  }
  const [seconds, overtones] = VOICES[kind];
  const attack = rate * (kind === "pluck" ? 0.004 : 0.012);
  for (const [times, share, quicker] of overtones) {
    const turn = 2 * Math.PI * pitch(note) * times / rate;
    const fade = Math.exp(-quicker * 2.2 / (seconds * rate));
    const count = Math.min(length, Math.ceil(seconds * rate * 3 / quicker));
    // A sine wave made by turning a point round a circle, which is much quicker than Math.sin.
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    let [x, y, strength] = [1, 0, share];
    for (let i = 0; i < count; i++) {
      put(i, y * strength * Math.min(1, i / attack) * Math.min(1, (count - i) / attack));
      [x, y] = [x * cos - y * sin, x * sin + y * cos];
      strength *= fade;
    }
  }
}

/** The whole loop as [left, right]. It stops for breath between sounds, so the page never freezes. */
export async function makeTune(rate, random = Math.random, breathe = async () => {}) {
  const sides = [0, 1].map(() => new Float32Array(Math.round(TUNE_SECONDS * rate)));
  const sounds = score();
  for (let i = 0; i < sounds.length; i++) {
    play(sounds[i], sides, rate, random);
    if (i % 8 === 7) await breathe();
  }
  return sides;
}
