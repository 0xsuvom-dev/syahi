// How the front page's typing follows the reader's scrolling.

const OPENING = 48; // letters a second for the headline
const CATCH_UP = 0.22; // share of the letters still missing that is typed in each 60th of a second

/** How many marks to show next, on the way from `shown` to `wanted`. `elapsed` is in milliseconds. */
export function nextCount(shown, wanted, elapsed, opening) {
  const gap = wanted - shown;
  if (!gap) return shown;
  const frames = Math.min(4, elapsed / (1000 / 60));
  const step = opening ? (elapsed / 1000) * OPENING : Math.max(1, Math.abs(gap) * (1 - (1 - CATCH_UP) ** frames));
  return Math.abs(gap) <= step ? wanted : shown + Math.sign(gap) * step;
}

/** How many of the sorted marks are due at this scroll position. */
export function countDue(marks, scroll) {
  let [low, high] = [0, marks.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (marks[middle].at <= scroll) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** How far along something is, from 0 to 1, when it runs between two scroll positions. */
export const progress = (scroll, from, to) => Math.max(0, Math.min(1, (scroll - from) / (to - from)));
