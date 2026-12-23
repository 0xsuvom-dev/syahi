// Draws a flowchart: pencil boxes first, then arrows, then the words. After an edit, boxes that
// stayed glide to their new places and only the new parts are sketched.

import { layoutChart } from "./core/chart-layout.js";
import { describeBlock } from "./core/letter.js";
import { arrowHead, outline, wobblyLine } from "./core/pencil.js";
import { seeded } from "./core/random.js";

const LINE = 20;
const GLIDE = 420; // milliseconds

function svg(name, attributes, ...children) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

const pencil = (path) => svg("path", { pathLength: 1, d: path });
const delay = (node, time) => node.style.setProperty("--wait", `${Math.round(time)}ms`);

function word(text, y, kind) {
  const node = svg("text", { x: 0, y, class: kind });
  node.textContent = text; // never innerHTML: the text comes from speech
  return node;
}

function boxPart(box, chartId) {
  // Each box has its own randomness, so it looks the same wherever it moves.
  const random = seeded(`${chartId}:${box.id}:${box.lines.join(" ")}`);
  const still = { ...box, x: 0, y: 0 };
  const words = box.lines.map((line, i) =>
    word(line, (i - (box.lines.length - 1) / 2) * LINE + 5, "in-box"));
  // Gone over twice, like a real pencil sketch.
  const group = svg("g", { class: "box" }, pencil(outline(still, random)), pencil(outline(still, random)), ...words);
  return {
    group,
    words,
    place: [[box.x, box.y]],
    look: JSON.stringify([box.lines, box.shape]),
    move: ([[x, y]]) => group.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`),
  };
}

function arrowPart(arrow, chartId) {
  const { from, to, label, labelAt } = arrow;
  const line = pencil("");
  const head = pencil("");
  const words = label ? [word(label, 5, labelAt.side ? "beside" : "on-arrow")] : [];
  const group = svg("g", { class: "arrow" }, line, head, ...words);
  return {
    group,
    words,
    place: [...arrow.points, [labelAt.x, labelAt.y]],
    look: JSON.stringify([label, labelAt.side, arrow.points.length]),
    move(place) {
      const points = place.slice(0, -1);
      const random = seeded(`${chartId}:${from}:${to}`);
      line.setAttribute("d", wobblyLine(points, random));
      head.setAttribute("d", arrowHead(points, random));
      const [x, y] = place.at(-1);
      for (const node of words) node.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    },
  };
}

/** Returns the drawing and how long, in milliseconds, it takes to draw itself. */
export function drawChart(block) {
  const { boxes, arrows, left, top, width, height } = layoutChart(block);
  const parts = new Map([
    ...boxes.map((box) => [`box ${box.id}`, boxPart(box, block.id)]),
    ...arrows.map((arrow) => [JSON.stringify([arrow.from, arrow.to]), arrowPart(arrow, block.id)]),
  ]);
  for (const part of parts.values()) part.move(part.place);

  const drawing = svg("svg", {
    viewBox: `${left} ${top} ${width} ${height}`,
    width: Math.ceil(width),
    height: Math.ceil(height),
    role: "img",
    "aria-label": describeBlock(block),
  }, ...[...parts.values()].map((part) => part.group));
  drawing.style.minWidth = `${Math.ceil(width * 0.7)}px`; // on a phone, scroll rather than shrink further
  return { drawing, parts, duration: schedule([...parts.values()], 0) };
}

/** Outlines first, then arrows, then words. Returns when the last one is done. */
function schedule(parts, start) {
  const step = Math.min(150, 1100 / parts.length);
  let time = start;
  for (const kind of ["box", "arrow"]) {
    for (const { group } of parts.filter((part) => part.group.classList.contains(kind))) {
      delay(group, time);
      time += step;
    }
    time += 200;
  }
  for (const node of parts.flatMap((part) => part.words)) {
    delay(node, time);
    time += step / 2;
  }
  return time + 300;
}

const origin = (drawing) => {
  const { x, y } = new DOMPoint(0, 0).matrixTransform(drawing.getScreenCTM().inverse());
  return [x, y];
};

/**
 * Put `after` in place of `before`, showing only what changed. Both come from drawChart.
 * Returns how long it takes, and a function that jumps to the end.
 */
export function changeChart(before, after, animate) {
  if (!animate) {
    before.drawing.replaceWith(after.drawing);
    return { duration: 0, finish() {} };
  }
  const [oldX, oldY] = origin(before.drawing);
  before.drawing.replaceWith(after.drawing);
  const [newX, newY] = origin(after.drawing);
  // Where the old drawing's points are in the new one's numbers.
  const shift = ([x, y]) => [x - oldX + newX, y - oldY + newY];

  const gliding = [];
  const fresh = [];
  for (const [key, part] of after.parts) {
    const old = before.parts.get(key);
    if (old?.look === part.look) gliding.push({ part, from: old.place.map(shift) });
    else fresh.push(part);
  }
  const gone = [...before.parts].filter(([key]) => !after.parts.has(key)).map(([, part]) => part);
  for (const part of gone) {
    part.move(part.place.map(shift));
    part.group.classList.add("gone");
    after.drawing.prepend(part.group);
  }
  for (const { group } of fresh) group.classList.add("fresh");
  const duration = schedule(fresh, gliding.length ? GLIDE * 0.7 : 0);

  let frame = 0;
  let start = null;
  const show = (t) => {
    const ease = 1 - (1 - t) ** 3;
    for (const { part, from } of gliding) {
      part.move(part.place.map(([x, y], i) => [from[i][0] + (x - from[i][0]) * ease, from[i][1] + (y - from[i][1]) * ease]));
    }
  };
  const step = (now) => {
    start ??= now;
    const t = Math.min(1, (now - start) / GLIDE);
    show(t);
    if (t < 1) frame = requestAnimationFrame(step);
    else for (const { group } of gone) group.remove();
  };
  show(0);
  frame = requestAnimationFrame(step);
  return {
    duration,
    finish() {
      cancelAnimationFrame(frame);
      show(1);
      for (const { group } of gone) group.remove();
      for (const { group } of fresh) group.classList.remove("fresh");
    },
  };
}
