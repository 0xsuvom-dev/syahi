// Where each box and arrow of a flowchart goes. Works in plain units (pixels at full size), top to
// bottom, so it can be tested without a browser.

const LETTER = 9; // average letter width
const LINE = 20;
const WRAP = 16; // letters per line in a box
const GAP_X = 36;
const GAP_Y = 54;
const LANE = 22; // space between arrows that go back up
const BEND = 26; // room an arrow needs when it passes a row of boxes

/** Break a label into short lines without splitting words. */
export function wrapLabel(label) {
  const lines = [""];
  for (const word of label.trim().split(/\s+/)) {
    const joined = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (joined.length <= WRAP || !lines.at(-1)) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines;
}

function boxSize(lines, shape) {
  const text = Math.max(...lines.map((line) => line.length)) * LETTER;
  const tall = lines.length * LINE;
  if (shape === "diamond") return { w: Math.max(120, text * 1.35 + 44), h: tall * 1.5 + 40 };
  if (shape === "ellipse") return { w: Math.max(96, text * 1.2 + 36), h: tall * 1.2 + 22 };
  return { w: Math.max(88, text + 32), h: tall + 22 };
}

/**
 * Follow the arrows from the top. Finds the arrows that go back to an earlier step, so the rest can
 * be ranked, and the order boxes are reached in, so branches keep their sides when a box is added.
 */
function followArrows(nodes, edges) {
  const out = new Map(nodes.map((node) => [node.id, []]));
  for (const edge of edges) out.get(edge.from).push(edge);
  const back = new Set();
  const seen = new Map(); // id -> "open" while its followers are being visited, then "done"
  const visit = (id) => {
    seen.set(id, "open");
    for (const edge of out.get(id)) {
      if (seen.get(edge.to) === "open") back.add(edge);
      else if (!seen.has(edge.to)) visit(edge.to);
    }
    seen.set(id, "done");
  };
  const hasIncoming = new Set(edges.map((edge) => edge.to));
  for (const node of nodes) if (!hasIncoming.has(node.id)) visit(node.id);
  for (const node of nodes) if (!seen.has(node.id)) visit(node.id);
  return { back, reached: [...seen.keys()] };
}

function rankNodes(nodes, forward) {
  const rank = new Map(nodes.map((node) => [node.id, 0]));
  for (let pass = 0; pass < nodes.length; pass++) {
    for (const { from, to } of forward) rank.set(to, Math.max(rank.get(to), rank.get(from) + 1));
  }
  return rank;
}

/** The y where a vertical line at `dx` from the middle meets the shape's bottom (side 1) or top (-1). */
function edgeOfShape(box, dx, side) {
  const across = Math.min(1, Math.abs(dx) / (box.w / 2));
  const reach = box.shape === "diamond" ? 1 - across
    : box.shape === "ellipse" ? Math.sqrt(1 - across ** 2) : 1;
  return box.y + side * (box.h / 2) * reach;
}

export function layoutChart({ nodes, edges }) {
  const { back, reached } = followArrows(nodes, edges);
  const forward = edges.filter((edge) => !back.has(edge));
  const rank = rankNodes(nodes, forward);

  const boxes = new Map(nodes.map((node) => {
    const lines = wrapLabel(node.label);
    return [node.id, { id: node.id, shape: node.shape, lines, ...boxSize(lines, node.shape), x: 0, y: 0 }];
  }));
  const rows = Array.from({ length: Math.max(...rank.values()) + 1 }, () => []);
  for (const id of reached) rows[rank.get(id)].push(boxes.get(id));

  // An arrow that skips rows gets an invisible point in each, so it never crosses a box.
  const routes = new Map();
  for (const edge of forward) {
    const route = [boxes.get(edge.from)];
    for (let r = rank.get(edge.from) + 1; r < rank.get(edge.to); r++) {
      const point = { point: true, w: BEND, h: 0, x: 0, y: 0 };
      rows[r].push(point);
      route.push(point);
    }
    route.push(boxes.get(edge.to));
    routes.set(edge, route);
  }

  const above = new Map();
  const below = new Map();
  const note = (map, key, value) => map.set(key, [...(map.get(key) ?? []), value]);
  for (const route of routes.values()) {
    for (let i = 1; i < route.length; i++) {
      note(above, route[i], route[i - 1]);
      note(below, route[i - 1], route[i]);
    }
  }
  placeRows(rows, above, below);

  let y = 0;
  for (const row of rows) {
    const tall = Math.max(...row.map((item) => item.h));
    for (const item of row) item.y = y + tall / 2;
    row.top = y;
    row.bottom = y + tall;
    y += tall + GAP_Y;
  }

  const arrows = edges.map((edge) => (back.has(edge)
    ? null : forwardArrow(edge, routes.get(edge), rows, rank)));
  const right = Math.max(...rows.flat().map((item) => item.x + item.w / 2));
  let lanes = 0;
  edges.forEach((edge, i) => {
    if (back.has(edge)) arrows[i] = backArrow(edge, boxes, rows, rank, right, lanes++);
  });

  const all = [...boxes.values()];
  const xs = [...all.flatMap((b) => [b.x - b.w / 2, b.x + b.w / 2]),
    ...arrows.flatMap((a) => [...a.points.map((p) => p[0]), ...labelSpan(a)])];
  const ys = [...all.flatMap((b) => [b.y - b.h / 2, b.y + b.h / 2]), ...arrows.flatMap((a) => a.points.map((p) => p[1]))];
  const edgeSpace = 6;
  const left = Math.min(...xs) - edgeSpace;
  const top = Math.min(...ys) - edgeSpace;
  return {
    boxes: all,
    arrows,
    left,
    top,
    width: Math.max(...xs) + edgeSpace - left,
    height: Math.max(...ys) + edgeSpace - top,
  };
}

function labelSpan({ label, labelAt }) {
  if (!label) return [];
  const wide = label.length * LETTER;
  return labelAt.side ? [labelAt.x + wide] : [labelAt.x - wide / 2, labelAt.x + wide / 2];
}

/** Order each row by its neighbours, then slide items towards them without overlapping. */
function placeRows(rows, above, below) {
  const middle = (items) => items.reduce((sum, item) => sum + item.x, 0) / items.length;
  const spread = (row) => {
    let x = 0;
    for (const item of row) {
      item.x = x + item.w / 2;
      x += item.w + GAP_X;
    }
    const shift = (x - GAP_X) / 2;
    for (const item of row) item.x -= shift;
  };
  const settle = (row, near) => {
    const wanted = new Map(row.map((item) => [item, near.has(item) ? middle(near.get(item)) : item.x]));
    row.sort((a, b) => wanted.get(a) - wanted.get(b));
    let edge = -Infinity;
    for (const item of row) {
      item.x = Math.max(wanted.get(item), edge + item.w / 2);
      edge = item.x + item.w / 2 + GAP_X;
    }
    // Pushing only to the right would make the row lean, so centre it on what it wanted.
    const lean = row.reduce((sum, item) => sum + item.x - wanted.get(item), 0) / row.length;
    for (const item of row) item.x -= lean;
  };
  rows.forEach(spread);
  for (let pass = 0; pass < 4; pass++) {
    for (const row of rows.slice(1)) settle(row, above);
    for (const row of rows.slice(0, -1).reverse()) settle(row, below);
  }
  for (const row of rows.slice(1)) settle(row, above);
}

function forwardArrow({ from, to, label }, route, rows, rank) {
  const first = route[0];
  const last = route.at(-1);
  const points = [[first.x, edgeOfShape(first, 0, 1)]];
  route.slice(1, -1).forEach((point, i) => {
    const row = rows[rank.get(from) + 1 + i];
    points.push([point.x, row.top - 8], [point.x, row.bottom + 8]);
  });
  points.push([last.x, edgeOfShape(last, 0, -1)]);
  const [a, b] = points;
  return { from, to, label, points, labelAt: { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, side: false } };
}

/** Down into the gap, out to a lane on the right, up, and in from above. Gaps never hold boxes. */
function backArrow({ from, to, label }, boxes, rows, rank, right, lane) {
  const start = boxes.get(from);
  const end = boxes.get(to);
  const laneX = right + LANE * (lane + 1);
  const x1 = start.x + start.w / 4;
  const x2 = end.x + end.w / 4;
  const low = rows[rank.get(from)].bottom + 14 + lane * 5;
  const high = rows[rank.get(to)].top - 20 - lane * 5;
  return {
    from,
    to,
    label,
    points: [[x1, edgeOfShape(start, start.w / 4, 1)], [x1, low], [laneX, low], [laneX, high],
      [x2, high], [x2, edgeOfShape(end, end.w / 4, -1)]],
    labelAt: { x: laneX + 8, y: (low + high) / 2, side: true },
  };
}
