// Turns scrolling into typing, forwards and backwards. Nothing runs while the page is still.
//
// A mark is something that is either on the paper or not: a letter, a box. { at, x, show, hide }
// A move is something that follows the scroll all the way: { from, to, set(progress) }

import { countDue, nextCount, progress } from "./core/pace.js";

/** `scroller` is the element that scrolls, if not the page itself. */
export function createScroll({ onMark, onFrame, scroller = null }) {
  const position = () => scroller?.scrollTop ?? scrollY;
  let marks = [];
  let moves = [];
  let shown = 0; // may be a fraction while the headline is typed
  let opening = true;
  let before = 0;
  let frame = 0;

  const until = (count) => {
    const [from, to] = [Math.floor(shown), Math.floor(count)];
    for (let i = from; i < to; i++) marks[i].show?.();
    for (let i = from - 1; i >= to; i--) marks[i].hide?.();
    shown = count;
    if (from !== to) onMark(marks[Math.max(0, to - 1)], to > from);
  };

  function draw(scroll) {
    for (const move of moves) {
      const now = progress(scroll, move.from, move.to);
      if (now === move.now) continue; // it is off screen, or finished
      move.now = now;
      move.set(now);
    }
    onFrame(scroll);
  }

  function step(now) {
    const scroll = position();
    const wanted = countDue(marks, scroll);
    if (scroll > 40) opening = false; // the reader doesn't want to wait
    until(nextCount(shown, wanted, Math.max(1, now - before), opening));
    before = now;
    draw(scroll);
    if (shown === wanted) opening = false;
    frame = shown === wanted && scroll === position() ? 0 : requestAnimationFrame(step);
  }

  const wake = () => {
    if (frame) return;
    before = performance.now();
    frame = requestAnimationFrame(step);
  };
  (scroller ?? window).addEventListener("scroll", wake, { passive: true });

  return {
    /** Start, or start again after the page was laid out anew. Only a visit's first letters are typed at reading speed. */
    use(nextMarks, nextMoves) {
      marks = nextMarks.toSorted((a, b) => a.at - b.at);
      moves = nextMoves;
      shown = 0;
      if (!opening || position() > 40) {
        opening = false;
        until(countDue(marks, position()));
      }
      draw(position());
      wake();
    },
    clear() {
      cancelAnimationFrame(frame);
      frame = 0;
      for (let i = Math.floor(shown) - 1; i >= 0; i--) marks[i].hide?.();
      [marks, moves, shown] = [[], [], 0];
    },
  };
}
