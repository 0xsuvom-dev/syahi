// Finding letters, the bin, backups, text and pages. No browser needed.

import assert from "node:assert/strict";
import { test } from "node:test";
import { readLetter } from "../../web/js/core/letter-check.js";
import { fileName, letterText } from "../../web/js/core/letter-text.js";
import * as L from "../../web/js/core/letter.js";
import * as library from "../../web/js/core/library.js";
import { joinLines, paginate } from "../../web/js/core/paginate.js";

const PIECES = [
  { type: "title", text: "Exam Week!" },
  { type: "text", text: "Kal milte hain." },
  { type: "table", columns: ["Day", "What | who"], rows: [["Mon", "Bio"], ["Tue", ""]] },
  { type: "diagram", title: "Plan", nodes: [{ id: "a", label: "Idea", shape: "box" }, { id: "b", label: "Good?", shape: "diamond" },
    { id: "c", label: "Alone", shape: "box" }], edges: [{ from: "a", to: "b", label: "" }, { from: "b", to: "a", label: "no" }] },
];
const full = () => L.setStamp(L.strikeLast(L.typeText(L.addPieces(L.createLetter(), PIECES), "\nhi there")), "postmark", 5);
const dated = (text, updatedAt, more = {}) => ({ ...L.typeText(L.createLetter(), text), updatedAt, ...more });
const DAY = 86_400_000;

test("copied text has Markdown tables and arrows, and no struck letters", () => {
  assert.equal(letterText(full()), `Exam Week!

Kal milte hain.

| Day | What \\| who |
| --- | --- |
| Mon | Bio |
| Tue |  |

Plan
Idea → Good?
Good? → Idea (no)
Alone

hi ther`);
  assert.match(letterText(full(), { markdown: true }), /^# Exam Week!\n[^]*\*\*Plan\*\*\n\n- Idea → Good\?\n/);
});

test("files are named after the letter, in any script", () => {
  const named = (text) => fileName(L.addPieces(L.createLetter(), [{ type: "title", text }]));
  assert.equal(named("Exam Week!"), "exam-week");
  assert.equal(named("../..//a:b"), "a-b");
  assert.equal(named("कल मिलते हैं"), "कल-मिलते-हैं");
  assert.equal(named("?!"), "letter");
  assert.ok(named("x".repeat(500)).length <= 60);
});

test("search finds every word in any order, ignoring capitals and accents", () => {
  const letters = [dated("Kal café chalein", 1), dated("exam kal hai", 3), dated("bas", 2)];
  const found = (search) => library.findLetters(letters, search).map((letter) => letter.updatedAt);
  assert.deepEqual(found(""), [3, 2, 1]);
  assert.deepEqual(found("KAL"), [3, 1]);
  assert.deepEqual(found("chal cafe"), [1]);
  assert.deepEqual(found("zzz"), []);
  assert.equal(library.findLetters([full()], "idea bio").length, 1, "looks inside tables and flowcharts");
});

test("letters are grouped by month, newest first", () => {
  const at = (...date) => new Date(...date).getTime();
  const letters = [dated("a", at(2026, 10, 30)), dated("b", at(2026, 11, 2)), dated("c", at(2026, 11, 23)), dated("d", at(2025, 11, 3))];
  assert.deepEqual(library.groupByMonth(library.findLetters(letters, "")).map((g) => [g.month, g.letters.length]),
    [["December 2026", 2], ["November 2026", 1], ["December 2025", 1]]);
});

test("the bin keeps a letter for 30 days", () => {
  assert.equal(library.daysLeft({ deletedAt: 0 }, 0), 30);
  assert.equal(library.daysLeft({ deletedAt: 0 }, 29.5 * DAY), 1);
  assert.equal(library.daysLeft({ deletedAt: 0 }, 30 * DAY), 0);
});

test("a backup restores exactly, and unknown or damaged parts are left out", () => {
  const letters = [full(), dated("two", 9, { deletedAt: 10 })];
  const read = library.readBackup(library.makeBackup(letters));
  assert.deepEqual(read, { letters, damaged: 0 });
  for (const bad of ["", "{", "[]", "null", '{"app":"other","backup":1,"letters":[]}', '{"app":"syahi","backup":2,"letters":[]}']) {
    assert.equal(library.readBackup(bad), null, bad);
  }
  const odd = { app: "syahi", backup: 1, letters: [null, 3, {}, { ...letters[0], extra: "<script>" }] };
  const some = library.readBackup(JSON.stringify(odd));
  assert.equal(some.damaged, 3);
  assert.deepEqual(some.letters, [letters[0]]);
});

test("a letter from outside is checked in every part", () => {
  const good = full();
  assert.deepEqual(readLetter(good), good);
  const wrong = {
    version: (l) => { l.schemaVersion = 2; }, id: (l) => { l.id = "../x"; }, time: (l) => { l.updatedAt = "now"; },
    paper: (l) => { l.style.paper = "url(x)"; }, style: (l) => { delete l.style; }, stamp: (l) => { l.stamp.kind = "x"; },
    "stamp date": (l) => { l.stamp.date = 1e99; }, "same id twice": (l) => { l.blocks[1].id = l.blocks[0].id; },
    level: (l) => { l.blocks[1].words[0].level = 4; }, struck: (l) => { l.blocks[1].words[0].struck = [99]; },
    pause: (l) => { l.blocks[1].words[0].pauseBefore = "x y"; }, row: (l) => { l.blocks[2].rows[0].pop(); },
    arrow: (l) => { l.blocks[3].edges[0].to = "n9"; }, type: (l) => { l.blocks[0].type = "html"; },
    title: (l) => { l.blocks[0].text = { toString: 1 }; }, "no words": (l) => { l.blocks[1].words = []; },
  };
  for (const [name, spoil] of Object.entries(wrong)) {
    const letter = structuredClone(good);
    spoil(letter);
    assert.equal(readLetter(letter), null, name);
  }
});

test("restoring keeps the newer letter and brings back deleted ones", () => {
  const a = dated("old", 1);
  const newer = { ...a, updatedAt: 5 };
  const merge = library.mergeBackup;
  assert.deepEqual(merge([], [a]), [a]);
  assert.deepEqual(merge([a], [a]), []);
  assert.deepEqual(merge([newer], [a]), [], "never replaced by something older");
  assert.deepEqual(merge([a], [newer]), [newer]);
  assert.deepEqual(merge([], [a, newer]), [newer]);
  assert.deepEqual(merge([{ ...newer, deletedAt: 4 }], [a]), [newer], "back from the bin, with its latest text");
});

test("pages never cut a line, and a title stays with what follows", () => {
  const lines = (count, more = {}) => Array.from({ length: count }, (_, i) => ({ top: i * 10, bottom: i * 10 + 8, ...more[i] }));
  assert.deepEqual(paginate(lines(5), 28), [{ from: 0, to: 28 }, { from: 30, to: 48 }]);
  assert.deepEqual(paginate(lines(5, { 2: { withNext: true } }), 28), [{ from: 0, to: 18 }, { from: 20, to: 48 }]);
  assert.deepEqual(paginate(lines(2, { 0: { withNext: true } }), 5).length, 2, "always moves on");
  assert.deepEqual(paginate([{ top: 0, bottom: 90 }, { top: 95, bottom: 99 }], 20).length, 2);
  assert.deepEqual(paginate([], 20), []);
  assert.deepEqual(joinLines([{ top: 1, bottom: 9 }, { top: 0, bottom: 8 }, { top: 11, bottom: 19 }]), [{ top: 0, bottom: 9 }, { top: 11, bottom: 19 }]);
});
