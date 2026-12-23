// The page a new account sees first. It shows what Syahi does, and makes way for the first words.

import { addPieces, createLetter } from "./letter.js";

/** Each word's loudness, as if someone had really said it. */
const SAID = [["Bas", .4], ["bolo.", .3], ["LOUD", 1, "short"], ["words", .4], ["come", .1], ["out", .2], ["darker.", .8]];

/** Short enough to be seen whole, on a phone too. */
export const createExample = () => addPieces(createLetter(), [
  { type: "text", words: SAID.map(([text, level, pauseBefore = "none"]) => ({ text, level, pauseBefore })) },
  { type: "table", columns: ["Say", "Get"], rows: [
    ["Umm, kal milte hain", "Clean text"],
    ["Table: Mon bio, Tue maths", "A table"],
    ["Flowchart: order, phir pack", "A flowchart"],
  ] },
  { type: "text", text: "Just an example. It clears when you start." },
]);
