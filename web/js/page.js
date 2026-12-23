// The letter on the paper: draws the blocks, types new ones out, rolls the paper and moves the capsule.

import { addWord, createView, updateWords, wordsOf } from "./blocks.js";
import { changeChart, drawChart } from "./chart.js";
import { element } from "./dom.js";
import { PAPER_REPEAT } from "./texture.js";

const FASTEST_READ = 45; // letters a second when typing out a dictation
const LONGEST_TYPING = 5; // seconds, however long the dictation is
const TYPING_ENDS = 1100; // milliseconds after the last letter, when the paper relaxes
const FADED = 0.18; // share of the page, at the top, where the letter has faded away
const NEAR_EDGE = 80; // pixels left on the line when the bell rings

/** @param on.strike called for each letter typed out. @param on.feed called when the paper rolls up. */
export function createPage({ roll, letter: letterNode, texture, capsule, guide, dark }, on) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const caret = element("span", "caret");
  const note = element("p", "note");
  const tail = element("p", "tail"); // the empty line after a title, table or flowchart
  const views = new Map(); // block id -> { block, node, ink, words, spans }
  let order = [];
  let shown = null;
  let playing = null; // the typing animation, if one is running
  let rolling = 0;
  let relax = 0;
  let selected = null;
  let columnRight = 0;

  // Rolling

  const rollPaper = () => {
    texture.style.transform = `translate3d(0, ${-(roll.scrollTop % PAPER_REPEAT)}px, 0)`;
  };
  const bottom = () => roll.scrollHeight - roll.clientHeight;

  function feed(duration = 130) {
    cancelAnimationFrame(rolling);
    const from = roll.scrollTop;
    const to = bottom();
    if (Math.abs(to - from) < 1) return;
    if (reduced.matches || !duration) {
      roll.scrollTop = to;
      return rollPaper();
    }
    let start = null;
    const step = (now) => {
      start ??= now;
      const t = Math.min(1, (now - start) / duration);
      roll.scrollTop = from + (to - from) * (1 - (1 - t) ** 3);
      rollPaper();
      if (t < 1) rolling = requestAnimationFrame(step);
    };
    rolling = requestAnimationFrame(step);
  }
  roll.addEventListener("scroll", rollPaper, { passive: true });
  for (const kind of ["wheel", "touchmove"]) { // the reader takes over
    roll.addEventListener(kind, () => cancelAnimationFrame(rolling), { passive: true });
  }

  /** Roll just enough to show something between the faded top and the rod. */
  function reveal(node) {
    const { top, bottom: end } = node.getBoundingClientRect();
    const view = roll.getBoundingClientRect();
    const highest = view.top + view.height * FADED;
    const lowest = view.bottom - 10;
    const by = end > lowest ? Math.min(end - lowest, Math.max(0, top - highest)) : Math.min(0, top - highest);
    cancelAnimationFrame(rolling);
    if (Math.abs(by) > 1) roll.scrollBy({ top: by, behavior: reduced.matches ? "auto" : "smooth" });
  }

  // Capsule

  function moveCapsule(x) {
    const at = `translate3d(${Math.round(x)}px, 0, 0)`;
    capsule.style.transform = at;
    dark.style.transform = at;
  }

  function placeCaret() {
    const last = views.get(order.at(-1));
    const inText = last?.block.type === "text";
    tail.hidden = inText;
    letterNode.append(tail);
    (inText ? last.ink : tail).append(caret);
  }

  /** Put the capsule under the next letter. Returns how much of the line is left. */
  function followCaret() {
    const { left } = caret.getBoundingClientRect();
    const x = Math.min(left, columnRight);
    moveCapsule(x);
    return columnRight - x;
  }

  function strike() {
    document.body.dataset.typing = "yes";
    clearTimeout(relax);
    relax = setTimeout(() => delete document.body.dataset.typing, TYPING_ENDS);
    if (!reduced.matches) {
      guide.animate([{ transform: "translateY(0)" }, { transform: "translateY(-7px)", offset: 0.3 },
        { transform: "translateY(0)" }], { duration: 90, easing: "ease-out" });
    }
  }

  // Blocks

  /** Redraw an edited flowchart, moving only what changed. */
  function updateChart(view) {
    view.change?.finish();
    view.node.classList.remove("drawing");
    const next = drawChart(view.block);
    view.change = changeChart(view.chart, next, !reduced.matches);
    view.chart = next;
  }

  function draw(letter, animate) {
    const ids = new Set(letter.blocks.map((block) => block.id));
    for (const [id, view] of views) {
      if (ids.has(id)) continue;
      view.node.remove();
      views.delete(id);
    }
    const fresh = [];
    let before = null;
    for (const block of letter.blocks) {
      let view = views.get(block.id);
      if (!view) {
        view = createView(block);
        views.set(block.id, view);
        fresh.push(view);
        if (view.ink && !animate) updateWords(view);
      } else if (view.block !== block) {
        view.block = block;
        if (view.chart) updateChart(view);
        else {
          if (caret.parentNode === view.ink) caret.remove();
          updateWords(view);
        }
      }
      const next = before ? before.node.nextSibling : letterNode.firstChild;
      if (view.node !== next) letterNode.insertBefore(view.node, next);
      before = view;
    }
    order = letter.blocks.map((block) => block.id);
    if (selected && !ids.has(selected)) selected = null;
    return fresh;
  }

  // Typing out a dictation

  function play(fresh) {
    for (const view of fresh) view.node.hidden = true;
    const letters = fresh.reduce((sum, { ink, block }) =>
      sum + (ink ? wordsOf(block).reduce((n, { text }) => n + [...text].length, 0) : 0), 0);
    const rate = Math.max(FASTEST_READ, letters / LONGEST_TYPING);
    const waiting = [...fresh];
    let view = null;
    let words = [];
    let hidden = []; // letters of the current word still to strike
    let due = 0;
    let before = null;
    let count = 0;
    let holdUntil = 0;

    const finish = () => {
      cancelAnimationFrame(playing.frame);
      playing = null;
      for (const each of fresh) {
        each.node.hidden = false;
        each.node.classList.remove("drawing");
        if (each.ink) {
          for (const node of each.ink.querySelectorAll(".unstruck")) node.classList.remove("unstruck");
          updateWords(each);
        }
      }
      placeCaret();
      feed();
      followCaret();
    };

    const nextBlock = () => {
      view = waiting.shift();
      if (!view) return false;
      view.node.hidden = false;
      if (view.ink) {
        words = [...wordsOf(view.block)];
        feed();
      } else {
        view.node.classList.add("drawing");
        holdUntil = performance.now() + view.duration;
        feed(Math.max(130, Math.min(view.duration, view.node.offsetHeight * 2.2)));
        moveCapsule(view.node.getBoundingClientRect().left);
        on.feed();
      }
      return true;
    };

    const step = (now) => {
      due += Math.min(60, now - (before ?? now)) * (rate / 1000);
      before = now;
      let struck = null;
      while (due >= 1) {
        if (now < holdUntil) {
          due = 0;
          break;
        }
        if (!hidden.length) {
          if (!words.length) {
            if (!nextBlock()) return finish();
            continue;
          }
          const lines = view.ink.offsetHeight;
          hidden = [...addWord(view, words.shift()).children]; // whole word at once, so it never jumps lines
          for (const node of hidden) node.classList.add("unstruck");
          if (view.ink.offsetHeight > lines && lines) on.feed();
          feed();
          if (!hidden.length) continue;
        }
        struck = hidden.shift();
        struck.classList.remove("unstruck");
        due--;
        on.strike(count++);
      }
      if (struck) {
        moveCapsule(Math.min(struck.getBoundingClientRect().right, columnRight));
        strike();
      }
      if (playing) playing.frame = requestAnimationFrame(step);
    };
    caret.remove();
    tail.hidden = true;
    due = 1;
    playing = { finish, frame: requestAnimationFrame(step) };
  }

  function measure() {
    const box = letterNode.getBoundingClientRect();
    columnRight = box.right - parseFloat(getComputedStyle(letterNode).paddingRight);
  }

  function select(id) {
    views.get(selected)?.node.classList.remove("selected");
    selected = id;
    const node = views.get(id)?.node;
    node?.classList.add("selected");
    node?.scrollIntoView({ block: "nearest", behavior: reduced.matches ? "auto" : "smooth" });
    return node ?? null;
  }

  return {
    /** Show the letter. With `animate`, new blocks are typed out. With `stay`, the paper doesn't roll. */
    show(letter, { animate = false, stay = false } = {}) {
      playing?.finish();
      shown = letter;
      const fresh = draw(letter, animate && !reduced.matches);
      if (animate && !reduced.matches && fresh.length) return play(fresh);
      placeCaret();
      if (!stay) feed();
      else if (selected) {
        const { node } = views.get(selected);
        const fits = node.offsetHeight < roll.clientHeight * (1 - FADED);
        reveal(fits ? node : node.querySelector(".fresh") ?? node);
      }
      followCaret();
    },
    /** A pencilled question under a flowchart, or null to rub it out. */
    setNote(id, text) {
      note.remove();
      note.textContent = text ?? "";
      if (!text) return;
      views.get(id)?.node.append(note);
      reveal(note);
    },
    /** After a key press. Returns what happened to the line, for the sounds. */
    typed(letter) {
      playing?.finish();
      const height = roll.scrollHeight;
      shown = letter;
      draw(letter, false);
      placeCaret();
      const left = followCaret();
      const newLine = roll.scrollHeight > height;
      if (newLine || roll.scrollTop < bottom() - 1) feed();
      strike();
      return { newLine, nearEdge: left < NEAR_EDGE };
    },
    finish: () => playing?.finish(),
    select,
    get selected() {
      return selected;
    },
    scrollBy(pages) {
      cancelAnimationFrame(rolling);
      roll.scrollBy({ top: pages * roll.clientHeight * 0.6, behavior: reduced.matches ? "auto" : "smooth" });
    },
    /** Roll back to the first line, where the stamp is. */
    showTop() {
      playing?.finish();
      cancelAnimationFrame(rolling);
      roll.scrollTo({ top: 0, behavior: reduced.matches ? "auto" : "smooth" });
    },
    /** After the window or the fonts change. */
    resize() {
      measure();
      if (!shown || playing) return;
      feed(0);
      followCaret();
    },
  };
}
