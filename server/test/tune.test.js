import assert from "node:assert/strict";
import test from "node:test";
import { makeTune, TUNE_SECONDS } from "../../web/js/core/tune.js";
import { seeded } from "../../web/js/core/random.js";

const RATE = 12_000;
const [left, right] = await makeTune(RATE, seeded("tune"), async () => {});

test("the tune is as long as it says, on both sides", () => {
  assert.equal(left.length, right.length);
  assert.ok(Math.abs(left.length / RATE - TUNE_SECONDS) < 0.01);
});

test("the tune is quiet, but never silent for long", () => {
  for (const side of [left, right]) {
    assert.ok(side.every((value) => Math.abs(value) < 0.8));
    for (let from = 0; from + RATE <= side.length; from += RATE) {
      assert.ok(side.subarray(from, from + RATE).some((value) => Math.abs(value) > 0.01), `silent at ${from / RATE} s`);
    }
  }
});

test("the end runs into the start without a click", () => {
  for (const side of [left, right]) {
    let usual = 0;
    for (let i = 1; i < side.length; i++) usual = Math.max(usual, Math.abs(side[i] - side[i - 1]));
    assert.ok(Math.abs(side[0] - side.at(-1)) <= usual);
  }
});
