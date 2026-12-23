// Valid JSON can still be a bad table or chart (PRD sections 4.4 and 8.2).

import { chartProblem } from "../../web/js/core/chart-edit.js";

/** Return why the pieces are unusable, or null if they are fine. */
export function checkPieces(pieces) {
  if (!Array.isArray(pieces)) return "no pieces";
  for (const piece of pieces) {
    let problem = null;
    if (piece.type === "table") problem = checkTable(piece);
    else if (piece.type === "diagram") problem = chartProblem(piece);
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

const OPERATIONS = ["add_node", "insert_after", "insert_between", "rename_node",
  "set_shape", "remove_node", "connect", "disconnect"];
const isText = (value, longest) => typeof value === "string" && value.length <= longest;

/** Copy the chart the page sent, keeping only the expected fields, or return null if it is unusable. */
export function readChart(chart) {
  try {
    const copy = {
      title: chart.title,
      nodes: chart.nodes.map(({ id, label, shape }) => ({ id, label, shape })),
      edges: chart.edges.map(({ from, to, label }) => ({ from, to, label })),
    };
    const fine = isText(copy.title, 200)
      && copy.nodes.every(({ id, label }) => isText(id, 40) && isText(label, 200))
      && copy.edges.every(({ label }) => isText(label, 200))
      && !chartProblem(copy);
    return fine ? copy : null;
  } catch {
    return null;
  }
}

/** Return why the model's edit is unusable, or null. Whether it fits the chart is checked in the page. */
export function checkEdit(edit) {
  if (!Array.isArray(edit?.operations)) return "no operations";
  if (edit.operations.some((operation) => !OPERATIONS.includes(operation?.op))) return "unknown operation";
  if (edit.question !== null && typeof edit.question !== "string") return "bad question";
  return null;
}
