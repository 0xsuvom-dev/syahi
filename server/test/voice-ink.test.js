// Voice ink, with made-up recordings: each word is a tone at a chosen loudness.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { align } from "../../web/js/core/align.js";
import { addPieces, blockText, createLetter } from "../../web/js/core/letter.js";
import { addVoiceInk, inkFor, normalise } from "../../web/js/core/voice-ink.js";
import { PAPER_COLOURS } from "../../web/js/texture.js";
import { meterLevel } from "../../web/js/wav.js";

const RATE = 16_000;
const text = (words) => [{ type: "text", text: words }];

/** "um:-30~0.6 hello" is "um" at -30 dB, then 0.6 s of silence, then "hello" at -25 dB. */
function record(script) {
  const sounds = [];
  const spoken = [];
  let at = 0;
  for (const part of script.split(" ")) {
    const [, word, level = -25, silence = 0.04] = part.match(/^([^:~]+)(?::(-?\d+))?(?:~([\d.]+))?$/u);
    const seconds = 0.3 + Number(silence);
    // Like Whisper, the word's time includes the silence after it.
    spoken.push({ word, start: at, end: at + seconds });
    const loud = 10 ** (Number(level) / 20) * Math.SQRT2;
    for (let i = 0; i < seconds * RATE; i++) {
      sounds.push(i < 0.3 * RATE ? loud * Math.sin(i / 5) : 0.0005 * Math.sin(i));
    }
    at += seconds;
  }
  return [spoken, Float32Array.from(sounds), RATE];
}
const ink = (cleaned, script) => addVoiceInk(text(cleaned), ...record(script))[0].words;
const levels = (words) => words.map(({ level }) => level);
const pauses = (words) => words.map(({ pauseBefore }) => pauseBefore);

test("removed fillers don't shift the words or join their pauses", () => {
  const words = ink("Kal milte hain.", "um:-40 kal:-15~0.5 matlab:-40~0.5 milte:-30 hain:-30");
  assert.deepEqual(words.map((word) => word.text), ["Kal", "milte", "hain."]);
  assert.equal(words[0].level, 1);
  assert.ok(words[1].level < 0.7);
  assert.deepEqual(pauses(words), ["none", "short", "none"], "two 0.5 s silences are not one of 1 s");
});

test("a word the writer replaced takes its neighbours' level", () => {
  const words = ink("we ship tomorrow evening", "we:-30 deliver:-10 tomorrow:-20 evening:-30");
  assert.equal(words[1].level, (words[0].level + words[2].level) / 2);
});

test("spoken words in Devanagari still match", () => {
  assert.deepEqual(align(["Kal", "subah", "milte", "hain."], ["कल", "सुबह", "मिलते", "हैं"]), [0, 1, 2, 3]);
  assert.equal(ink("kal milte hain", "कल:-30 मिलते:-12 हैं:-30")[1].level, 1);
});

test("when someone corrects themselves, the last time counts", () => {
  assert.deepEqual(align(["Monday", "ko"], ["monday", "nahi", "monday", "ko"]), [2, 3]);
  assert.deepEqual(align(["main", "ghar"], ["mein", "xyz", "ghar"]), [0, 2]);
});

test("steady speech gives even ink, not made-up emphasis", () => {
  assert.deepEqual(levels(ink("a b c d", "a:-25 b:-23 c:-26 d:-24")), [0.5, 0.5, 0.5, 0.5]);
});

test("one shouted word is clearly the darkest, in a short or a long recording", () => {
  for (const count of [3, 12, 60]) {
    const script = Array.from({ length: count }, (_, i) => `word${i}:${i === 2 ? -10 : -26 + (i % 3)}`);
    const found = levels(ink(script.map((word) => word.split(":")[0]).join(" "), script.join(" ")));
    assert.equal(found[2], 1, `${count} words`);
    found.forEach((level, i) => assert.ok(i === 2 || level <= 0.7, `${count} words: ${level}`));
  }
});

test("a shout followed by silence is as dark as one that isn't", () => {
  const found = levels(ink("no stop now please", "no:-28 stop:-12~1.2 now:-12 please:-28"));
  assert.ok(Math.abs(found[1] - found[2]) < 0.05, found.join());
});

test("pauses become gaps, measured in the sound", () => {
  const words = ink("a1 b2 c3 d4 e5", "a1~0.2 b2~0.6 c3~1.2 d4~2.5 e5");
  assert.deepEqual(pauses(words), ["none", "none", "short", "long", "breath"]);
  const block = addPieces(createLetter(), addVoiceInk(text("a1 b2"), ...record("a1~2.5 b2"))).blocks[0];
  assert.equal(block.words[1].pauseBefore, "breath");
  assert.equal(blockText(block), "a1 b2", "the text itself never gets extra spaces");
});

test("empty input changes nothing", () => {
  const [spoken, samples] = record("hello");
  assert.deepEqual(addVoiceInk([], spoken, samples, RATE), []);
  for (const [words, sound] of [[[], samples], [undefined, samples], [spoken, new Float32Array()]]) {
    assert.deepEqual(addVoiceInk(text("hello"), words, sound, RATE), text("hello"));
  }
  assert.deepEqual(normalise([]), []);
  const silent = addVoiceInk(text("hello"), spoken, new Float32Array(RATE), RATE);
  assert.ok(silent[0].words[0].level === 0.5);
  assert.equal(addVoiceInk(text("hello"), [{ word: "hello", start: 90, end: 91 }], samples, RATE)[0].words[0].level, null);
});

test("if few words match, the whole paragraph gets even ink", () => {
  const words = ink("one two three four five", "one:-10 zebra:-30 lamp:-30 cloud:-30 mountain:-30");
  assert.deepEqual(levels(words), [null, null, null, null, null]);
});

test("titles, tables and flowcharts stay even, but keep their place in the matching", () => {
  const pieces = [
    { type: "title", text: "Exam" },
    { type: "table", columns: ["Day"], rows: [["Monday"]] },
    { type: "text", text: "Exam Monday" },
  ];
  const [title, table, paragraph] = addVoiceInk(pieces, ...record("exam:-30 day:-30 monday:-30 exam:-10 monday:-30"));
  assert.equal(title, pieces[0]);
  assert.equal(table, pieces[1]);
  assert.equal(paragraph.words[0].level, 1);
});

test("a full 5-minute recording is matched quickly", () => {
  const spoken = Array.from({ length: 900 }, (_, i) => `word${(i * 7919) % 400}`);
  const started = performance.now();
  const matches = align(spoken.filter((_, i) => i % 5), spoken);
  assert.ok(performance.now() - started < 1000);
  assert.ok(matches.every((match) => match >= 0));
});

test("the needle rises with the voice", () => {
  const [quiet, talk, shout] = [0.001, 0.05, 0.4].map((size) => meterLevel(new Float32Array(100).fill(size)));
  assert.ok(quiet < 0.05 && talk > 0.5 && talk < 0.8 && shout === 1);
  assert.equal(meterLevel(new Float32Array()), 0);
});

test("the palest ink keeps 4.5:1 contrast on every paper", () => {
  const css = readFileSync(new URL("../../web/style.css", import.meta.url), "utf8");
  const colour = (selector) => css.match(new RegExp(`${selector.replace(/[[\]]/g, "\\$&")} \\{[^}]*--ink: #(\\w{6})`))[1]
    .match(/../g).map((part) => parseInt(part, 16));
  const share = (selector) => Number(css.match(new RegExp(`${selector.replace(/[[\]]/g, "\\$&")} \\{[^}]*--faintest: (\\d+)%`))[1]) / 100;
  const inks = { black: colour(":root"), blue: colour('[data-ink="blue"]'), brown: colour('[data-ink="brown"]') };
  const light = (rgb) => rgb.map((value) => value / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
  assert.ok(inkFor(0).strength / 100 <= share(":root"));
  for (const [paperName, paper] of Object.entries(PAPER_COLOURS)) {
    for (const [inkName, dark] of Object.entries(inks)) {
      const least = paperName === "grey" && inkName === "brown"
        ? share('[data-paper="grey"][data-ink="brown"]') : share(":root");
      const seen = dark.map((value, i) => value * least + paper[i] * (1 - least));
      const contrast = (light(paper) + 0.05) / (light(seen) + 0.05);
      assert.ok(contrast >= 4.5, `${inkName} on ${paperName}: ${contrast.toFixed(2)}`);
    }
  }
});
