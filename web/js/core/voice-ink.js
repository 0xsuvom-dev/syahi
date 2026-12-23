// Voice ink: how loud each word was, and how long the speaker paused before it.
//
// Whisper's word times run edge to edge: a silence is counted as part of the word beside it. So the
// times only say which word is where. Loudness and pauses are measured in the sound itself.

import { align, plain } from "./align.js";
import { splitWords } from "./letter.js";

const FRAME = 0.02; // seconds
const STEADY = 6; // dB; a smaller range than this is ordinary speech, not emphasis
const STANDS_OUT = 3; // dB above nearly all the other words: said louder on purpose
const ENOUGH = 0.4; // share of a paragraph's words that must be matched
const NO_SPEECH_GAP = 12; // dB between quiet and loud moments; less means there are no real silences
const PAUSES = [[1.8, "breath"], [0.9, "long"], [0.4, "short"]]; // seconds of silence

function percentile(sorted, share) {
  const at = share * (sorted.length - 1);
  const low = Math.floor(at);
  return sorted[low] + ((sorted[low + 1] ?? sorted[low]) - sorted[low]) * (at - low);
}
const ascending = (values) => [...values].sort((a, b) => a - b);

/** Loudness of every 20 ms in dB, and the level below which a moment counts as silent. */
function listen(samples, rate) {
  const size = Math.round(rate * FRAME);
  const frames = [];
  for (let start = 0; start + size <= samples.length; start += size) {
    let sum = 0;
    for (let i = start; i < start + size; i++) sum += samples[i] ** 2;
    frames.push(10 * Math.log10(sum / size + 1e-10));
  }
  const sorted = ascending(frames);
  const [quiet, loud] = [percentile(sorted, 0.1), percentile(sorted, 0.95)];
  return { frames, silentBelow: loud - quiet < NO_SPEECH_GAP ? -Infinity : (quiet + loud) / 2 };
}

/** Each spoken word's loudness in dB, from its sounding moments only. Null if it has none. */
function measureLoudness({ frames, silentBelow }, words) {
  return words.map(({ start, end }) => {
    const first = Math.floor(start / FRAME);
    const own = frames.slice(first, Math.max(first + 1, Math.ceil(end / FRAME)))
      .filter((level) => level >= silentBelow);
    if (!own.length) return null;
    return 10 * Math.log10(own.reduce((sum, level) => sum + 10 ** (level / 10), 0) / own.length);
  });
}

/**
 * Turn dB into 0 (quietest) to 1 (loudest) within this recording.
 * Ordinary variation is spread out only if it is wide enough. A word that stands out above nearly
 * all the others is always darkest, even when the rest is steady.
 */
export function normalise(loudness) {
  const known = ascending(loudness.filter((level) => level !== null));
  if (!known.length) return loudness.map(() => null);
  const low = percentile(known, 0.1);
  const usual = percentile(known, 0.9);
  const top = known.at(-1);
  const steady = usual - low < STEADY;
  const shout = top - usual >= STANDS_OUT;
  const loudOrdinary = shout ? 0.6 : 1; // leaves room above ordinary words for the shouted one
  return loudness.map((level) => {
    if (level === null) return null;
    const ordinary = steady ? 0.5
      : loudOrdinary * Math.max(0, Math.min(1, (level - low) / (usual - low)));
    if (!shout || level <= usual) return ordinary;
    return ordinary + (1 - ordinary) * ((level - usual) / (top - usual));
  });
}

/** The longest silence, in seconds, between each spoken word and the one before it. */
function measureSilences({ frames, silentBelow }, words) {
  const longest = words.map(() => 0);
  const note = (from, to) => {
    // It belongs to the nearest place where one word ends and the next begins.
    let nearest = 0;
    let distance = Infinity;
    for (let i = 0; i <= words.length; i++) {
      const edge = i ? (words[i - 1].end + (words[i] ?? words[i - 1]).start) / 2 : words[0].start;
      const place = i === words.length ? words[i - 1].end : edge;
      const away = Math.max(from - place, place - to, 0);
      if (away < distance) [nearest, distance] = [i, away];
    }
    if (nearest < words.length) longest[nearest] = Math.max(longest[nearest], to - from);
  };
  let start = null;
  frames.forEach((level, i) => {
    if (level < silentBelow) start ??= i;
    else if (start !== null) {
      if ((i - start) * FRAME >= PAUSES.at(-1)[0]) note(start * FRAME, i * FRAME);
      start = null;
    }
  });
  return longest;
}

const pauseName = (seconds) => PAUSES.find(([least]) => seconds >= least)?.[1] ?? "none";

/** Every word of a piece, in reading order. */
function wordsIn(piece) {
  if (piece.type === "table") return splitWords([...piece.columns, ...piece.rows.flat()].join(" "));
  if (piece.type === "diagram") return splitWords([piece.title, ...piece.nodes.map((n) => n.label)].join(" "));
  return splitWords(piece.text);
}

/**
 * Give each paragraph `words` with a `level` (0 to 1, or null for even ink) and a `pauseBefore`.
 * Titles, tables and flowcharts keep even ink, but still take part in the matching.
 */
export function addVoiceInk(pieces, spoken, samples, rate) {
  if (!spoken?.length || !samples?.length) return pieces;
  const sound = listen(samples, rate);
  const levels = normalise(measureLoudness(sound, spoken));
  const silences = measureSilences(sound, spoken);
  const lists = pieces.map(wordsIn);
  const matches = align(lists.flat(), spoken.map(({ word }) => word));

  let from = 0;
  return pieces.map((piece, i) => {
    const words = lists[i];
    const own = matches.slice(from, from += words.length);
    return piece.type === "text" ? { ...piece, words: inkParagraph(words, own, levels, silences) } : piece;
  });
}

function inkParagraph(words, matches, levels, silences) {
  const even = words.map((text) => ({ text, level: null, pauseBefore: "none" }));
  const real = words.filter((word) => plain(word)).length; // a dash on its own is not a word
  const matched = matches.filter((match) => match >= 0).length;
  if (!matched || matched / real < ENOUGH) return even;

  const known = matches.map((match) => (match < 0 ? null : levels[match]));
  const nearest = (i, step) => {
    for (; i >= 0 && i < known.length; i += step) if (known[i] !== null) return known[i];
    return null;
  };
  return words.map((text, i) => {
    const near = [nearest(i, -1), nearest(i, 1)].filter((level) => level !== null);
    const level = known[i] ?? (near.length ? near.reduce((a, b) => a + b) / near.length : null);
    let pause = 0;
    if (i && matches[i] >= 0 && matches[i - 1] >= 0) { // the longest single silence, not the total
      pause = Math.max(...silences.slice(matches[i - 1] + 1, matches[i] + 1));
    }
    return { text, level, pauseBefore: pauseName(pause) };
  });
}

/** How a level looks (PRD 4.3): opacity in percent, and an extra outline in pixels when loud. */
export function inkFor(level) {
  return {
    strength: Math.round((0.72 + 0.28 * level) * 1000) / 10,
    outline: Math.round(Math.max(0, level - 0.5) * 2 * 70) / 100,
  };
}
