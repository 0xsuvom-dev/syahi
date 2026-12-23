// Draws a flowchart: pencil boxes first, then arrows, then the words.

import { layoutChart } from "./core/chart-layout.js";
import { describeBlock } from "./core/letter.js";
import { arrowHead, outline, wobblyLine } from "./core/pencil.js";
import { seeded } from "./core/random.js";

const LINE = 20;

function svg(name, attributes, ...children) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

/** Returns the drawing and how long, in milliseconds, it takes to draw itself. */
export function drawChart(block) {
  const { boxes, arrows, left, top, width, height } = layoutChart(block);
  const random = seeded(block.id);
  const step = Math.min(150, 1100 / (boxes.length + arrows.length));
  let time = 0;

  const stroke = (kind, paths) => {
    const group = svg("g", { class: kind },
      ...paths.map((path) => svg("path", { pathLength: 1, d: path })));
    group.style.setProperty("--wait", `${Math.round(time)}ms`);
    time += step;
    return group;
  };

  // Every outline is gone over twice, like a real pencil sketch.
  const shapes = boxes.map((box) => stroke("box", [outline(box, random), outline(box, random)]));
  time += 200;
  const lines = arrows.map(({ points }) =>
    stroke("arrow", [wobblyLine(points, random), arrowHead(points, random)]));
  time += 200;

  const words = [];
  const write = (text, x, y, kind) => {
    const node = svg("text", { x, y, class: kind });
    node.textContent = text; // never innerHTML: the text comes from speech
    node.style.setProperty("--wait", `${Math.round(time)}ms`);
    words.push(node);
  };
  for (const { x, y, lines: text } of boxes) {
    text.forEach((line, i) => write(line, x, y + (i - (text.length - 1) / 2) * LINE + 5, "in-box"));
    time += step / 2;
  }
  for (const { label, labelAt } of arrows) {
    if (label) write(label, labelAt.x, labelAt.y + 5, labelAt.side ? "beside" : "on-arrow");
  }

  const drawing = svg("svg", {
    viewBox: `${left} ${top} ${width} ${height}`,
    width: Math.ceil(width),
    height: Math.ceil(height),
    role: "img",
    "aria-label": describeBlock(block),
  }, ...shapes, ...lines, ...words);
  drawing.style.minWidth = `${Math.ceil(width * 0.7)}px`; // on a phone, scroll rather than shrink further
  return { drawing, duration: time + 300 };
}
