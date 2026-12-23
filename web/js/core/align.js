// Matches the cleaned words on the page to the words that were spoken, in order.

import { romaniseText } from "./romanise.js";

const ALIKE = 0.6; // from 0 (nothing in common) to 1 (the same)

/** "Subah," and "सुबह" become "subah", so spelling details don't get in the way. */
export const plain = (word) => romaniseText(word).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** 1 minus the edits needed, as a share of the longer word. 0 when that would be under ALIKE. */
function similarity(a, b) {
  if (a === b) return a ? 1 : 0;
  const longest = Math.max(a.length, b.length);
  if (Math.abs(a.length - b.length) > longest * (1 - ALIKE)) return 0;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  const alike = 1 - row[b.length] / longest;
  return alike >= ALIKE ? alike : 0;
}

/**
 * For each cleaned word, the index of its spoken word, or -1.
 * When someone repeats themselves, the last time counts: that is the one they meant.
 */
export function align(cleaned, spoken) {
  const words = cleaned.map(plain);
  const heard = spoken.map(plain);
  const known = new Map(); // the same pairs of words come up again and again
  const alike = (a, b) => {
    const key = `${a} ${b}`;
    if (!known.has(key)) known.set(key, similarity(a, b));
    return known.get(key);
  };

  // best[i * wide + j] is the best total for the first i cleaned and first j spoken words.
  const wide = heard.length + 1;
  const best = new Float32Array((words.length + 1) * wide);
  for (let i = 1; i <= words.length; i++) {
    for (let j = 1; j <= heard.length; j++) {
      const at = i * wide + j;
      const match = alike(words[i - 1], heard[j - 1]);
      best[at] = Math.max(best[at - 1], best[at - wide], match ? best[at - wide - 1] + match : 0);
    }
  }
  const matches = new Array(words.length).fill(-1);
  for (let i = words.length, j = heard.length; i && j;) {
    const at = i * wide + j;
    const match = alike(words[i - 1], heard[j - 1]);
    if (match && best[at] === Math.fround(best[at - wide - 1] + match)) {
      matches[--i] = --j;
    } else if (best[at] === best[at - 1]) j--;
    else i--;
  }
  return matches;
}
