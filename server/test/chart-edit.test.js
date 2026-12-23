// Spoken flowchart edits: the rules, the 30 test commands, and a comparison with the Python version.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { applyOperations, chartProblem, InvalidEdit } from "../../web/js/core/chart-edit.js";
import { createHistory } from "../../web/js/core/history.js";
import { addPieces, createLetter, replaceBlock } from "../../web/js/core/letter.js";

const { charts, commands } = JSON.parse(readFileSync(new URL("../../bench/commands.json", import.meta.url)));

/** "a b? c; a>b b>c:yes" is boxes a, b and c, with two arrows. IDs are the names. */
function chart(text) {
  const [boxes, arrows = ""] = text.split(";");
  return {
    title: "",
    nodes: boxes.trim().split(" ").map((id) => ({ id, label: id, shape: "box" })),
    edges: arrows.trim().split(" ").filter(Boolean).map((arrow) => {
      const [, from, to, label = ""] = arrow.match(/^(\w+)>(\w+)(?::(\w+))?$/);
      return { from, to, label };
    }),
  };
}
const show = ({ nodes, edges }) => {
  const names = new Map(nodes.map(({ id, label }) => [id, label]));
  return `${[...names.values()].join(" ")}; ${edges.map(({ from, to, label }) =>
    `${names.get(from)}>${names.get(to)}${label && `:${label}`}`).join(" ")}`.trim();
};
const op = (name, fields) => ({ op: name, node: null, to: null, new_id: null, label: null, shape: null, ...fields });

function good(before, operations, after) {
  const start = chart(before);
  const copy = structuredClone(start);
  assert.equal(show(applyOperations(start, [operations].flat())), after);
  assert.deepEqual(start, copy, "the original chart must not change");
}
function bad(before, operations, question = null) {
  const start = chart(before);
  const copy = structuredClone(start);
  assert.throws(() => applyOperations(start, [operations].flat()), (error) => {
    assert.ok(error instanceof InvalidEdit, error.stack);
    assert.equal(error.question, question);
    return true;
  });
  assert.deepEqual(start, copy, "a refused edit must change nothing");
}

test("add_node", () => {
  good("a", op("add_node", { label: " x " }), "a x;");
  bad("a", op("add_node", { label: "  " }));
  bad("a b c d e f g h i j k l", op("add_node", { label: "x" }));
});

test("insert_after", () => {
  good("a b; a>b", op("insert_after", { node: "b", label: "x" }), "a b x; a>b b>x");
  good("a b; a>b:yes", op("insert_after", { node: "a", label: "x" }), "a b x; a>x:yes x>b");
  bad("a b c; a>b a>c", op("insert_after", { node: "a", label: "x" }), 'Before which box: "b" or "c"?');
  bad("a b; a>b", op("insert_after", { node: "z", label: "x" }));
  bad("a b; a>b", op("insert_after", { node: "a" }));
});

test("insert_between", () => {
  good("a b c; a>b:yes a>c", op("insert_between", { node: "a", to: "b", label: "x" }), "a b c x; a>x:yes a>c x>b");
  bad("a b; a>b", op("insert_between", { node: "b", to: "a", label: "x" }));
});

test("rename_node and set_shape", () => {
  good("a b; a>b", op("rename_node", { node: "a", label: "x" }), "x b; x>b");
  bad("a", op("rename_node", { node: "a", label: "" }));
  assert.equal(applyOperations(chart("a"), [op("set_shape", { node: "a", shape: "diamond" })]).nodes[0].shape, "diamond");
  bad("a", op("set_shape", { node: "a" }));
  bad("a", op("set_shape", { node: "a", shape: "star" }));
});

test("remove_node", () => {
  good("a b c; a>b:yes b>c", op("remove_node", { node: "b" }), "a c; a>c:yes");
  good("a b c d; a>b b>c b>d", op("remove_node", { node: "b" }), "a c d;");
  good("a b c; a>b b>c a>c:no", op("remove_node", { node: "b" }), "a c; a>c:no");
  good("a b; a>b b>a", op("remove_node", { node: "b" }), "a;");
  bad("a", op("remove_node", { node: "a" }));
  bad("a b", op("remove_node", { node: "z" }));
});

test("connect and disconnect", () => {
  good("a b", op("connect", { node: "a", to: "b", label: "ok" }), "a b; a>b:ok");
  bad("a b; a>b", op("connect", { node: "a", to: "b" }));
  bad("a b", op("connect", { node: "a", to: "a" }));
  good("a b; a>b", op("disconnect", { node: "a", to: "b" }), "a b;");
  bad("a b; a>b", op("disconnect", { node: "b", to: "a" }));
});

test("one command can build on its own new boxes, and is all or nothing", () => {
  good("a b; a>b", [op("insert_after", { node: "a", new_id: "new1", label: "x" }),
    op("insert_after", { node: "new1", new_id: "new2", label: "y" }),
    op("connect", { node: "b", to: "new2", label: null })], "a b x y; a>x x>y y>b b>y");
  bad("a b; a>b", [op("rename_node", { node: "a", label: "x" }), op("remove_node", { node: "z" })]);
  bad("a", [op("add_node", { new_id: "new1", label: "x" }), op("add_node", { new_id: "new1", label: "y" })]);
  bad("a", op("explode", { node: "a" }));
  bad("a", op("constructor", { node: "a" }));
});

/** The chart without IDs or order, as bench/diagram.py compares them. */
function signature({ nodes, edges }) {
  const plain = (text) => text.toLowerCase().trim().split(/\s+/).join(" ");
  const names = new Map(nodes.map(({ id, label }) => [id, plain(label)]));
  return [nodes.map(({ id, shape }) => `${names.get(id)}|${shape}`).sort(),
    edges.map(({ from, to, label }) => `${names.get(from)}|${names.get(to)}|${plain(label)}`).sort()];
}

test("the 30 test commands give their expected charts", () => {
  const clear = commands.filter(({ expected }) => expected);
  assert.equal(commands.length, 30);
  assert.equal(clear.length, 25);
  for (const { id, chart: name, operations, expected } of clear) {
    assert.deepEqual(signature(applyOperations(charts[name], operations)), signature(expected), id);
  }
});

test("4,000 random edits give exactly what the Python version gives", () => {
  let seed = 11;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const pick = (list) => list[random(list.length)];
  const names = ["add_node", "insert_after", "insert_between", "rename_node", "set_shape", "remove_node", "connect", "disconnect"];
  const cases = Array.from({ length: 4000 }, () => {
    const start = pick(Object.values(charts));
    const ids = [...start.nodes.map(({ id }) => id), "new1", "missing"];
    const operations = Array.from({ length: 1 + random(3) }, () => {
      // Half the time use a real arrow, so that enough edits are valid.
      const arrow = random(2) && start.edges.length ? pick(start.edges) : { from: pick(ids), to: pick(ids) };
      return op(pick(names), { node: arrow.from, to: arrow.to, new_id: pick([null, "new1", "new2"]),
        label: pick(["X", "Y z", "", null]), shape: pick(["box", "ellipse", "diamond", null]) });
    });
    return { chart: start, operations };
  });
  const ours = cases.map(({ chart: start, operations }) => {
    try {
      return applyOperations(start, operations);
    } catch (error) {
      if (error instanceof InvalidEdit) return null;
      throw error;
    }
  });
  const python = JSON.parse(execFileSync("python3", ["-c", `
import json, sys
from diagram import InvalidEdit, apply_operations
def run(case):
    try: return apply_operations(case["chart"], case["operations"])
    except InvalidEdit: return None
print(json.dumps([run(case) for case in json.load(sys.stdin)]))`], {
    cwd: fileURLToPath(new URL("../../bench", import.meta.url)),
    input: JSON.stringify(cases), maxBuffer: 1e8, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
  }));
  assert.deepEqual(ours, python);
  const valid = ours.filter(Boolean);
  assert.ok(valid.length > 500 && valid.length < 3500, `${valid.length} valid edits`);
  assert.ok(valid.every((result) => chartProblem(result) === null));
});

test("a dictated chart gets its own IDs, and undo restores the exact chart", () => {
  const piece = { type: "diagram", title: "", nodes: [{ id: "start", label: "A", shape: "box" }, { id: "2", label: "B", shape: "box" }],
    edges: [{ from: "start", to: "2", label: "" }] };
  const letter = addPieces(createLetter(), [piece]);
  const [block] = letter.blocks;
  assert.deepEqual(block.nodes.map(({ id }) => id), ["n1", "n2"]);
  assert.deepEqual(block.edges, [{ from: "n1", to: "n2", label: "" }]);
  const before = structuredClone(letter);
  const history = createHistory(letter);
  history.change(replaceBlock(letter, applyOperations(block, [
    op("insert_after", { node: "n1", label: "X" }), op("rename_node", { node: "n2", label: "C" })])));
  assert.equal(history.current.blocks[0].id, block.id);
  assert.equal(show(history.current.blocks[0]), "A C X; A>X X>C");
  history.undo();
  assert.deepEqual(history.current, before);
});
