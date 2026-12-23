// Plain versions of each piece. Milestone 3 replaces these with the paper.

function element(name, text) {
  const node = document.createElement(name);
  if (text !== undefined) node.textContent = text; // never innerHTML: the text comes from speech
  return node;
}

function table({ columns, rows }) {
  const node = element("table");
  const head = node.createTHead().insertRow();
  for (const column of columns) {
    const cell = element("th", column);
    cell.scope = "col";
    head.append(cell);
  }
  const body = node.createTBody();
  for (const row of rows) {
    const line = body.insertRow();
    for (const value of row) line.insertCell().textContent = value;
  }
  return node;
}

function diagram({ title, nodes, edges }) {
  const node = element("figure");
  if (title) node.append(element("figcaption", title));
  const labels = new Map(nodes.map(({ id, label }) => [id, label]));
  const joined = new Set(edges.flatMap(({ from, to }) => [from, to]));
  const list = element("ul");
  for (const { from, to, label } of edges) {
    const arrow = label ? ` → (${label}) ` : " → ";
    list.append(element("li", labels.get(from) + arrow + labels.get(to)));
  }
  for (const { id, label } of nodes) if (!joined.has(id)) list.append(element("li", label));
  node.append(list);
  return node;
}

export function renderPiece(piece) {
  if (piece.type === "table") return table(piece);
  if (piece.type === "diagram") return diagram(piece);
  return element(piece.type === "title" ? "h2" : "p", piece.text);
}
