// Checks a letter that comes from outside, such as a backup file, and copies only the parts we know.

import { chartProblem } from "./chart-edit.js";
import { INKS, PAPERS, STAMPS } from "./letter.js";

const PAUSES = ["none", "short", "long", "breath"];

class Wrong extends Error {}
const need = (condition) => { if (!condition) throw new Wrong(); };
const text = (value) => { need(typeof value === "string"); return value; };
const list = (value) => { need(Array.isArray(value)); return value; };
const oneOf = (options, value) => { need(options.includes(value)); return value; };
const time = (value) => { need(Number.isFinite(value) && value >= 0 && value < 8.64e15); return value; };
const id = (value) => { need(typeof value === "string" && /^[\w-]{1,64}$/.test(value)); return value; };

function readWord(word) {
  const { level } = word;
  need(level === null || (Number.isFinite(level) && level >= 0 && level <= 1));
  text(word.text);
  const count = [...word.text].length;
  const struck = [...new Set(list(word.struck))];
  need(struck.every((i) => Number.isInteger(i) && i >= 0 && i < count));
  return { text: word.text, level, pauseBefore: oneOf(PAUSES, word.pauseBefore), struck };
}

function readBlock(block) {
  const base = { id: id(block.id), type: block.type };
  if (block.type === "title") return { ...base, text: text(block.text) };
  if (block.type === "text") {
    need(list(block.words).length);
    return { ...base, words: block.words.map(readWord) };
  }
  if (block.type === "table") {
    const columns = list(block.columns).map(text);
    need(columns.length);
    const rows = list(block.rows).map((cells) => list(cells).map(text));
    need(rows.every((cells) => cells.length === columns.length));
    return { ...base, columns, rows };
  }
  need(block.type === "diagram");
  const chart = {
    ...base,
    title: text(block.title),
    nodes: list(block.nodes).map((node) => ({ id: id(node.id), label: text(node.label), shape: text(node.shape) })),
    edges: list(block.edges).map(({ from, to, label }) => ({ from: id(from), to: id(to), label: text(label) })),
  };
  need(!chartProblem(chart));
  return chart;
}

/** A clean copy of the letter, or null if it isn't one. */
export function readLetter(value) {
  try {
    need(value.schemaVersion === 1);
    const blocks = list(value.blocks).map(readBlock);
    need(new Set(blocks.map((block) => block.id)).size === blocks.length);
    return {
      schemaVersion: 1,
      id: id(value.id),
      createdAt: time(value.createdAt),
      updatedAt: time(value.updatedAt),
      deletedAt: value.deletedAt === null ? null : time(value.deletedAt),
      style: {
        paper: oneOf(PAPERS, value.style.paper),
        ink: oneOf(INKS, value.style.ink),
        voiceInkOn: value.style.voiceInkOn === true,
      },
      stamp: value.stamp === null ? null : { kind: oneOf(STAMPS, value.stamp.kind), date: time(value.stamp.date) },
      blocks,
      ...(value.copy === true && { copy: true }), // the other version, when two devices changed one letter
    };
  } catch (error) {
    if (error instanceof Wrong || error instanceof TypeError) return null;
    throw error;
  }
}
