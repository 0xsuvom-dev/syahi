// What makes a flowchart valid, and how spoken edits change it (PRD section 4.4).
// The same rules as bench/diagram.py; a test compares the two on thousands of random edits.

export const SHAPES = ["box", "ellipse", "diamond"];
const MAX_NODES = 12;

/** Return why a chart is unusable, or null if it is fine. */
export function chartProblem({ nodes, edges }) {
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

export class InvalidEdit extends Error {
  /** `question` is set when asking the speaker would settle it. */
  constructor(reason, question = null) {
    super(reason);
    this.question = question;
  }
}

/** Return an edited copy. Throws InvalidEdit, leaving the original alone, if anything is wrong. */
export function applyOperations(chart, operations) {
  const edited = {
    ...chart,
    nodes: chart.nodes.map((node) => ({ ...node })),
    edges: chart.edges.map((edge) => ({ ...edge })),
  };
  const edit = createEditor(edited);
  for (const operation of operations) {
    if (!Object.hasOwn(edit, operation.op)) throw new InvalidEdit("unknown operation");
    edit[operation.op](operation);
  }
  const problem = chartProblem(edited);
  if (problem) throw new InvalidEdit(problem);
  return edited;
}

function createEditor(chart) {
  const originalIds = new Set(chart.nodes.map((node) => node.id));
  const usedIds = new Set(originalIds);
  const temporary = new Map(); // the model's new_id -> permanent ID

  function find(given) {
    const node = chart.nodes.find(({ id }) => id === (temporary.get(given) ?? given));
    if (!node) throw new InvalidEdit("no such box");
    return node;
  }
  const arrow = (from, to) => chart.edges.find((edge) => edge.from === from.id && edge.to === to.id);
  const addArrow = (from, to, label = "") => chart.edges.push({ from, to, label });

  function labelOf({ label }) {
    const text = (label ?? "").trim();
    if (!text) throw new InvalidEdit("empty label");
    return text;
  }

  function addBox(operation) {
    const label = labelOf(operation);
    let number = 1;
    while (usedIds.has(`n${number}`)) number++;
    const id = `n${number}`;
    usedIds.add(id);
    const given = operation.new_id;
    if (given) {
      if (temporary.has(given) || originalIds.has(given)) throw new InvalidEdit("new_id is already used");
      temporary.set(given, id);
    }
    chart.nodes.push({ id, label, shape: operation.shape || "box" });
    return id;
  }

  /** Route an arrow through a new box. Its label stays on the first half. */
  function splice(edge, operation) {
    const id = addBox(operation);
    const end = edge.to;
    edge.to = id;
    addArrow(id, end);
  }

  return {
    add_node: addBox,
    insert_after(operation) {
      const node = find(operation.node);
      const outgoing = chart.edges.filter((edge) => edge.from === node.id);
      if (outgoing.length > 1) {
        const choices = outgoing.map((edge) => `"${find(edge.to).label}"`);
        throw new InvalidEdit("several outgoing arrows",
          `Before which box: ${choices.slice(0, -1).join(", ")} or ${choices.at(-1)}?`);
      }
      if (outgoing.length) splice(outgoing[0], operation);
      else addArrow(node.id, addBox(operation));
    },
    insert_between(operation) {
      const edge = arrow(find(operation.node), find(operation.to));
      if (!edge) throw new InvalidEdit("no arrow between those boxes");
      splice(edge, operation);
    },
    rename_node(operation) {
      find(operation.node).label = labelOf(operation);
    },
    set_shape({ node, shape }) {
      if (!SHAPES.includes(shape)) throw new InvalidEdit("no shape given");
      find(node).shape = shape;
    },
    remove_node(operation) {
      const { id } = find(operation.node);
      const incoming = chart.edges.filter((edge) => edge.to === id);
      const outgoing = chart.edges.filter((edge) => edge.from === id);
      chart.nodes = chart.nodes.filter((node) => node.id !== id);
      chart.edges = chart.edges.filter((edge) => edge.from !== id && edge.to !== id);
      if (incoming.length !== 1 || outgoing.length !== 1) return;
      const { from, label } = incoming[0];
      const { to, label: nextLabel } = outgoing[0];
      const joined = chart.edges.some((edge) => edge.from === from && edge.to === to);
      if (from !== to && !joined) addArrow(from, to, label || nextLabel);
    },
    connect(operation) {
      const from = find(operation.node);
      const to = find(operation.to);
      if (from === to) throw new InvalidEdit("a box cannot point to itself");
      if (arrow(from, to)) throw new InvalidEdit("that arrow already exists");
      addArrow(from.id, to.id, (operation.label ?? "").trim());
    },
    disconnect(operation) {
      const edge = arrow(find(operation.node), find(operation.to));
      if (!edge) throw new InvalidEdit("no arrow between those boxes");
      chart.edges = chart.edges.filter((each) => each !== edge);
    },
  };
}
