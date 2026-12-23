// Turns a letter's blocks into page elements. Used by the page being written and by saved copies.

import { drawChart } from "./chart.js";
import { describeBlock } from "./core/letter.js";
import { seeded } from "./core/random.js";
import { inkFor } from "./core/voice-ink.js";
import { element } from "./dom.js";

const UNEVEN = 6; // how many slightly different ways a letter can sit; see .v0 to .v5 in style.css

/** One word, a span for each letter, so each can sit a little differently. */
function wordSpan({ text, struck = [], level = null }, seed) {
  const random = seeded(seed);
  const node = element("span", "word");
  if (level !== null) { // style.css uses these only while voice ink is on
    const { strength, outline } = inkFor(level);
    node.classList.add("voiced");
    node.style.setProperty("--level-strength", `${strength}%`);
    node.style.setProperty("--level-outline", `${outline}px`);
  }
  [...text].forEach((letter, i) => {
    const crossed = struck.includes(i) ? " struck" : "";
    node.append(element("span", `v${Math.floor(random() * UNEVEN)}${crossed}`, letter));
  });
  return node;
}

function tableView({ columns, rows }) {
  const table = element("table");
  const line = (cells, name, i) => {
    const row = element("tr");
    row.style.setProperty("--wait", `${i * 170}ms`);
    for (const text of cells) {
      const cell = element(name);
      if (name === "th") cell.scope = "col";
      cell.append(element("span", "", text));
      row.append(cell);
    }
    return row;
  };
  const head = table.createTHead();
  head.append(line(columns, "th", 0));
  table.createTBody().append(...rows.map((cells, i) => line(cells, "td", i + 1)));
  return { content: table, duration: (rows.length + 1) * 170 + 400 };
}

export function createView(block) {
  const node = element("div", `block ${block.type}`);
  node.dataset.id = block.id;
  const view = { block, node, ink: null, words: [], spans: [], duration: 0 };
  if (block.type === "text" || block.type === "title") {
    view.ink = element(block.type === "title" ? "h2" : "p", "ink");
    if (block.type === "text") { // read whole words aloud, not one letter at a time
      view.ink.ariaHidden = "true";
      view.spoken = element("p", "spoken");
      node.append(view.spoken);
    }
    node.append(view.ink);
  } else if (block.type === "table") {
    const { content, duration } = tableView(block);
    node.append(content);
    view.duration = duration;
  } else {
    if (block.title) node.append(element("p", "chart-title", block.title));
    view.chart = drawChart(block);
    node.append(view.chart.drawing);
    view.duration = view.chart.duration;
  }
  return view;
}

export const wordsOf = (block) => (block.type === "title"
  ? block.text.split(/\s+/).map((text) => ({ text })) : block.words);

export const addWord = (view, word) => {
  if (view.spans.length) {
    // A pause is one wide space, so copied text never has extra spaces or line breaks.
    const pause = word.pauseBefore ?? "none";
    view.ink.append(pause === "none" ? " " : element("span", `gap ${pause}`, " "));
  }
  const span = wordSpan(word, `${view.block.id}:${view.spans.length}`);
  view.ink.append(span);
  view.spans.push(span);
  view.words.push(word);
  return span;
};

/** Bring a paragraph up to date, touching only the words that changed. */
export function updateWords(view) {
  const words = wordsOf(view.block);
  let same = 0;
  while (same < view.words.length && view.words[same] === words[same]) same++;
  while (view.spans.length > same) {
    const span = view.spans.pop();
    if (view.spans.length) span.previousSibling.remove(); // the space before it
    span.remove();
  }
  view.words.length = same;
  for (const word of words.slice(same)) addWord(view, word);
  if (view.spoken) view.spoken.textContent = describeBlock(view.block);
}
