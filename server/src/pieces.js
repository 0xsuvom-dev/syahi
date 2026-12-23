// Valid JSON can still be a bad table or chart (PRD sections 4.4 and 8.2).

const SHAPES = ["box", "ellipse", "diamond"];
const MAX_NODES = 12;

/** Return why the pieces are unusable, or null if they are fine. */
export function checkPieces(pieces) {
  if (!Array.isArray(pieces)) return "no pieces";
  for (const piece of pieces) {
    let problem = null;
    if (piece.type === "table") problem = checkTable(piece);
    else if (piece.type === "diagram") problem = checkChart(piece);
    else if (typeof piece.text !== "string") problem = "a piece has no text";
    if (problem) return problem;
  }
  return null;
}

function checkTable({ columns, rows }) {
  if (!columns.length) return "a table has no columns";
  if (rows.some((row) => row.length !== columns.length)) return "a table row has the wrong length";
  return null;
}

export function checkChart({ nodes, edges }) {
  const ids = new Set(nodes.map((node) => node.id));
  if (nodes.length < 1 || nodes.length > MAX_NODES) return "a chart has too few or too many boxes";
  if (ids.size !== nodes.length) return "two boxes share an ID";
  if (nodes.some((node) => !node.label.trim())) return "a box has an empty label";
  if (nodes.some((node) => !SHAPES.includes(node.shape))) return "unknown shape";
  const seen = new Set();
  for (const { from, to } of edges) {
    if (!ids.has(from) || !ids.has(to)) return "an arrow points to a missing box";
    if (from === to) return "an arrow goes from a box to itself";
    const pair = JSON.stringify([from, to]);
    if (seen.has(pair)) return "duplicate arrow";
    seen.add(pair);
  }
  return null;
}
