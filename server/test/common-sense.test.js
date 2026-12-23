// What is settled without the AI, and, more important, what is not.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { applyOperations } from "../../web/js/core/chart-edit.js";
import { understand } from "../../web/js/core/common-sense.js";

const typed = (said) => understand(said)?.pieces?.[0].text ?? null;

test("plain English is tidied and typed", () => {
  for (const [said, written] of Object.entries({
    "The library closes at nine on Friday.": "The library closes at nine on Friday.",
    "um, i think we should leave before the rain": "I think we should leave before the rain.",
    "I will, uh, call the bank tomorrow. they open at ten": "I will, call the bank tomorrow. They open at ten.",
    "Can you send me the notes from the last class?": "Can you send me the notes from the last class?",
    "I like the blue one because it looks like the sea.": "I like the blue one because it looks like the sea.",
    "I finished the first chapter of my notes.": "I finished the first chapter of my notes.",
    "Umm the summer museum was humming.": "The summer museum was humming.",
  })) assert.equal(typed(said), written);
});

test("anything that needs thought goes to the AI", () => {
  for (const said of [
    "Meet me at six, no wait, seven at the station.", "The green one, actually the blue one is better.",
    "We should, you know, start with the design.", "I want to like rest on Sunday and do the laundry.",
    "Make a flowchart, idea, then draft, then ship.", "The heading should be weekend plan.",
    "Make a table with the day and the task.", "We take the order, then we cook it, then we pack it for them.",
    "First we take the order and we pack it.", "We take the order. Finally, we pack it.", "I I think that the plan is good.", "I want I want to go to the park.",
    "Kal library mein milte hain yaar.", "Main kal class nahi aa pahunga.", "Bring the charger aur the notes.",
    "The meeting is कल at nine.", "Weekend plans Goa trip Rahul", "Hello there.", "Okay, so the interview was good for them.",
    `${"I think that this is a very long story about the trip. ".repeat(8)}`, "", "...",
  ]) assert.equal(understand(said), null, said);
});

test("a command counts only when it is the whole recording", () => {
  for (const [said, command] of Object.entries({
    "Undo that.": "undo", "Um, please undo.": "undo", "Scratch that": "undo", "Redo.": "redo", "New page.": "new-page",
    "Okay, start a new page, please.": "new-page", "Delete the last paragraph.": "delete-last", "Copy this.": "copy",
    "Show me my letters.": "letters", "Open my notes": "letters", "New note.": "new-page", "Turn on the lamp.": "lamp-on", "Turn the light off": "lamp-off",
  })) assert.deepEqual(understand(said), { command }, said);
  for (const said of ["I had to undo that.", "Undo that and start again with the plan.", "There is a new page in the book.",
    "Delete the last word.", "Copy this and send it to them."]) {
    assert.equal(understand(said)?.command, undefined, said);
  }
  assert.equal(typed("Type undo that."), "Undo that.");
});

const bench = JSON.parse(readFileSync(new URL("../../bench/commands.json", import.meta.url)));

test("simple flowchart changes match the bench, and the rest go to the AI", () => {
  const { commands, charts } = bench;
  const settled = [];
  for (const each of commands) {
    const chart = { id: "c", type: "diagram", ...charts[each.chart] };
    const known = understand(each.command, { chart, previous: null });
    if (!known) continue;
    settled.push(each.id);
    assert.ok(each.expected, `${each.id} should have been a question`);
    const { title, nodes, edges } = applyOperations(chart, known.change.operations);
    const plain = (c) => JSON.stringify({ title: c.title, nodes: c.nodes, edges: c.edges }).toLowerCase();
    assert.equal(plain({ title, nodes, edges }), plain(each.expected), each.id);
  }
  assert.deepEqual(settled, ["en-01", "en-02", "en-03", "en-05", "en-07"]);
});

test("flowchart changes: every kind, and doubt", () => {
  const chart = { nodes: [["a", "Order aaya"], ["b", "Payment"], ["c", "Pack food"]].map(([id, label]) => ({ id, label, shape: "box" })),
    edges: [{ from: "a", to: "b", label: "" }, { from: "b", to: "c", label: "" }] };
  const change = (said, previous = null) => understand(said, { chart, previous })?.change?.operations[0] ?? null;
  const short = (said) => { const { op, node, to, label, shape } = change(said); return [op, node, to, label, shape]; };
  assert.deepEqual(short("Add UPI check between payment and pack food."), ["insert_between", "b", "c", "UPI check", "box"]);
  assert.deepEqual(short("Connect pack food to payment"), ["connect", "c", "b", null, null]);
  assert.deepEqual(short("Disconnect order aaya from the payment box"), ["disconnect", "a", "b", null, null]);
  assert.deepEqual(short("Please turn payment into a decision."), ["set_shape", "b", null, null, "diamond"]);
  for (const said of ["Remove the marketing step", "Remove payment and pack food", "Change payment to a diamond", "Change payment to something better",
    "Add testing after payment and then add review after that", "Payment ke baad testing add karo", "Make payment a banana", "Add it after payment",
    "The library closes at nine on Friday."]) assert.equal(change(said), null, said);
  assert.equal(understand("Remove payment", { chart, previous: { command: "x", question: "y" } }), null);
});
