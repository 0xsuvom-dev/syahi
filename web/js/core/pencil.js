// Lines that look drawn by hand, as SVG path data.

const STEP = 60; // a new small wobble about every 60 units

/** A slightly wobbly line through the points. */
export function wobblyLine(points, random, wobble = 1.1) {
  const off = (size) => (random() - 0.5) * 2 * size;
  const at = ([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  let from = points[0];
  let path = `M${at(from)}`;
  for (const to of points.slice(1)) {
    const pieces = Math.max(1, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / STEP));
    const start = from;
    const between = (t) => [start[0] + (to[0] - start[0]) * t, start[1] + (to[1] - start[1]) * t];
    for (let i = 0; i < pieces; i++) {
      const bend = between((i + 0.5) / pieces).map((value) => value + off(wobble * 1.6));
      const end = i === pieces - 1 ? to : between((i + 1) / pieces).map((value) => value + off(wobble));
      path += `Q${at(bend)} ${at(end)}`;
    }
    from = to;
  }
  return path;
}

/** The outline of a flowchart box, ending a little past where it started. */
export function outline({ shape, x, y, w, h }, random) {
  const nudge = () => (random() - 0.5) * 2.4;
  const right = w / 2;
  const down = h / 2;
  if (shape === "ellipse") {
    const turns = 20;
    const begin = -2 + random() * 0.4;
    const points = Array.from({ length: turns + 2 }, (_, i) => {
      const angle = begin + (i / turns) * Math.PI * 2;
      return [x + Math.cos(angle) * right + nudge() * 0.4, y + Math.sin(angle) * down + nudge() * 0.4];
    });
    return smoothLine(points);
  }
  const corners = shape === "diamond"
    ? [[0, -down], [right, 0], [0, down], [-right, 0]]
    : [[-right, -down], [right, -down], [right, down], [-right, down]];
  const points = [...corners, corners[0]].map(([dx, dy]) => [x + dx + nudge(), y + dy + nudge()]);
  return wobblyLine(points, random);
}

function smoothLine(points) {
  const at = (x, y) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  let path = `M${at(...points[0])}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nextX, nextY] = points[i + 1];
    path += `Q${at(x, y)} ${at((x + nextX) / 2, (y + nextY) / 2)}`;
  }
  return path;
}

/** The two short strokes at the end of an arrow. */
export function arrowHead(points, random, size = 9) {
  const [x, y] = points.at(-1);
  const [fromX, fromY] = points.at(-2);
  const angle = Math.atan2(y - fromY, x - fromX);
  const side = (turn) => {
    const a = angle + Math.PI + turn + (random() - 0.5) * 0.15;
    return [x + Math.cos(a) * size, y + Math.sin(a) * size];
  };
  return wobblyLine([side(0.48), [x, y], side(-0.48)], random, 0.4);
}
