// The letter, undo and flowchart layout. No browser needed.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { applyOperations } from "../../web/js/core/chart-edit.js";
import { layoutChart, wrapLabel } from "../../web/js/core/chart-layout.js";
import { createHistory } from "../../web/js/core/history.js";
import * as L from "../../web/js/core/letter.js";
import { seeded } from "../../web/js/core/random.js";
import * as waves from "../../web/js/core/sound-waves.js";

const texts = (letter) => letter.blocks.map(L.blockText);

test("typing by hand", () => {
  let letter = L.typeText(L.createLetter(), "Dear June,\nhello  there");
  assert.deepEqual(texts(letter), ["Dear June,", "hello there"]);
  assert.equal(letter.blocks[1].words.length, 3, "a double space is kept on the page");
  letter = L.typeText(L.typeText(letter, " "), "x");
  assert.deepEqual(texts(letter), ["Dear June,", "hello there x"]);
  const afterTable = L.typeText(L.addPieces(letter, [{ type: "table", columns: ["a"], rows: [] }]), "y");
  assert.equal(afterTable.blocks.at(-1).type, "text");
});

test("backspace strikes, or erases", () => {
  const letter = L.typeText(L.createLetter(), "to go");
  let struck = L.strikeLast(L.strikeLast(L.strikeLast(letter)));
  assert.equal(texts(struck)[0], "t");
  assert.deepEqual(struck.blocks[0].words.map((w) => w.text), ["to", "go"], "struck letters stay");
  struck = L.typeText(struck, "ne");
  assert.equal(texts(struck)[0], "t ne");
  let erased = letter;
  for (let i = 0; i < 3; i++) erased = L.eraseLast(erased);
  assert.deepEqual(texts(erased), ["to"]);
  for (let i = 0; i < 9; i++) erased = L.eraseLast(erased);
  assert.deepEqual(erased.blocks, []);
  assert.deepEqual(texts(letter), ["to go"], "the original is untouched");
});

test("dictated pieces, names and lengths", () => {
  const letter = L.addPieces(L.typeText(L.createLetter(), "\n"), [
    { type: "text", text: "kal subah  jaldi uthna hai yaar kyunki exam" }, { type: "title", text: "Exam Week" }]);
  assert.equal(letter.blocks.length, 2, "an empty paragraph is replaced");
  assert.equal(L.letterName(letter), "Exam Week");
  assert.equal(L.letterName(L.deleteBlock(letter, letter.blocks[1].id)), "kal subah jaldi uthna hai yaar…");
  assert.equal(L.letterLength(letter), 42 + 9);
  assert.ok(L.isBlank(L.createLetter()) && !L.isBlank(letter));
});

test("undo and redo restore exactly, and group quick typing", () => {
  let time = 0;
  const first = L.createLetter();
  const history = createHistory(first, () => time);
  for (const char of "hi") history.change(L.typeText(history.current, char), { typing: true });
  time += 5000;
  history.change(L.typeText(history.current, "!"), { typing: true });
  const full = history.current;
  history.undo();
  assert.deepEqual(texts(history.current), ["hi"]);
  history.undo();
  assert.equal(history.current, first);
  assert.equal(history.undo(), false);
  history.redo();
  history.redo();
  assert.equal(history.current, full);
  history.undo();
  history.change(first);
  assert.equal(history.redo(), false, "a new change clears redo");
});

const inside = ([x, y], box) => Math.abs(x - box.x) < box.w / 2 - 2 && Math.abs(y - box.y) < box.h / 2 - 2;

function checkLayout(name, chart) {
  const { boxes, arrows, left, top, width, height } = layoutChart(chart);
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
    const apart = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2;
    assert.ok(apart, `${name}: ${a.lines} overlaps ${b.lines}`);
  }));
  for (const arrow of arrows) {
    arrow.points.slice(1).forEach((to, i) => {
      const from = arrow.points[i];
      for (let t = 0; t <= 1; t += 0.02) {
        const at = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
        assert.ok(Number.isFinite(at[0] + at[1]));
        assert.ok(at[0] >= left && at[0] <= left + width && at[1] >= top && at[1] <= top + height);
        for (const box of boxes) {
          if (box.id === arrow.from || box.id === arrow.to) continue;
          assert.ok(!inside(at, box), `${name}: ${arrow.from}→${arrow.to} crosses ${box.lines}`);
        }
      }
    });
  }
  return { boxes, arrows, width };
}

test("flowchart layout never overlaps boxes or runs an arrow through one", () => {
  const { charts, commands } = JSON.parse(readFileSync(new URL("../../bench/commands.json", import.meta.url)));
  for (const [name, chart] of Object.entries(charts)) checkLayout(name, chart);
  for (const { id, expected } of commands) if (expected) checkLayout(id, expected);

  const make = (count, pairs) => ({
    nodes: Array.from({ length: count }, (_, i) => ({ id: `${i}`, label: `Step number ${i}`, shape: ["box", "ellipse", "diamond"][i % 3] })),
    edges: pairs.map(([from, to]) => ({ from: `${from}`, to: `${to}`, label: "" })),
  });
  checkLayout("one box", make(1, []));
  checkLayout("no arrows", make(12, []));
  checkLayout("two-way", make(2, [[0, 1], [1, 0]]));
  checkLayout("ring", make(4, [[0, 1], [1, 2], [2, 3], [3, 0]]));
  checkLayout("skips", make(6, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [0, 5], [0, 3], [1, 4]]));

  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 400; round++) {
    const count = 2 + random(11);
    const pairs = new Map();
    for (let i = 0; i < random(count * 2); i++) {
      const pair = [random(count), random(count)];
      if (pair[0] !== pair[1]) pairs.set(pair.join(), pair);
    }
    checkLayout(`random ${round}`, make(count, [...pairs.values()]));
  }
});

test("steps run downwards and labels wrap between words", () => {
  const { boxes } = checkLayout("chain", {
    nodes: ["Idea", "Draft", "Ship"].map((label) => ({ id: label, label, shape: "box" })),
    edges: [{ from: "Idea", to: "Draft", label: "" }, { from: "Draft", to: "Ship", label: "" }],
  });
  assert.ok(boxes[0].y < boxes[1].y && boxes[1].y < boxes[2].y);
  assert.equal(boxes[0].x, boxes[2].x);
  assert.deepEqual(wrapLabel("Documents sahi hain kya bhai"), ["Documents sahi", "hain kya bhai"]);
});

test("sounds are audible, never too loud, and end quietly", () => {
  for (const [name, wave] of Object.entries(waves)) {
    const samples = wave(48_000, seeded(name));
    const loudest = Math.max(...samples.map(Math.abs));
    assert.ok(loudest > 0.3 && loudest <= 1, `${name}: ${loudest}`);
    assert.ok(samples.every(Number.isFinite) && Math.abs(samples.at(-1)) < 0.01, name);
  }
});

test("emoji are struck and erased whole", () => {
  const letter = L.typeText(L.createLetter(), "hi");
  const smiling = L.addPieces(L.createLetter(), [{ type: "text", text: "hi 😀" }]);
  assert.equal(texts(L.strikeLast(smiling))[0], "hi");
  assert.equal(texts(L.eraseLast(smiling))[0], "hi");
  assert.equal(L.describeBlock(letter.blocks[0]), "hi");
});

test("branches keep their sides when a box is added to one of them", () => {
  const chart = {
    nodes: ["a", "b", "yes", "no"].map((id) => ({ id, label: id, shape: "box" })),
    edges: [["a", "b"], ["b", "yes"], ["b", "no"]].map(([from, to]) => ({ from, to, label: "" })),
  };
  const place = (edited) => Object.fromEntries(layoutChart(edited).boxes.map(({ id, x }) => [id, x]));
  assert.ok(place(chart).yes < place(chart).no);
  const operation = { op: "insert_between", node: "b", to: "yes", label: "test" };
  const after = place(applyOperations(chart, [operation]));
  assert.ok(after.n1 < after.no && after.yes < after.no);
});
