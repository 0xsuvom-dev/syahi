// Scenes that play with the scroll. An "act" is a tall section whose stage stays in view while it plays;
// 0 is when it comes into view and 1 is when it leaves. Used beside sign-up, in the key guide and at home.

import { seeded } from "./core/random.js";
import { element } from "./dom.js";
import { createScroll } from "./scroll.js";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const frames = async (count) => { while (count--) await new Promise(requestAnimationFrame); };

function splitWords(heading) {
  const words = heading.textContent.split(" ");
  heading.ariaLabel = heading.textContent;
  heading.replaceChildren(...words.flatMap((word, i) => {
    const node = element("span", "", word);
    node.ariaHidden = "true";
    return i ? [" ", node] : [node];
  }));
}

/** Words are thrown onto the stage one after another. */
function throwWords(act, start, follow) {
  const words = [...act.querySelectorAll("h2 span")];
  const random = seeded(act.id);
  words.forEach((word, i) => {
    const from = start + i * 0.022;
    const away = `translate(${(random() - 0.5) * 7}em, ${1.5 + random() * 2}em) rotate(${(random() - 0.5) * 90}deg) scale(1.9)`;
    follow(word, [{ offset: 0, opacity: 0, transform: away }, { offset: from, opacity: 0, transform: away, easing: "cubic-bezier(.2,.9,.3,1.25)" }, { offset: from + 0.07, opacity: 1, transform: "none" }, { offset: 1, opacity: 1, transform: "none" }]);
  });
  const last = start + words.length * 0.022 + 0.04;
  for (const line of act.querySelectorAll(".stage p, .stage a")) {
    follow(line, [{ offset: 0, opacity: 0, transform: "translateY(1em)" }, { offset: last, opacity: 0, transform: "translateY(1em)" }, { offset: last + 0.05, opacity: 1, transform: "none" }, { offset: 1, opacity: 1, transform: "none" }]);
  }
}

/** One keyframe. */
export const at = (offset, transform, more) => ({ offset, transform, ...more });

/**
 * `root` holds the acts and `scroller` is what scrolls, if not the page itself. plan(add) describes the acts:
 * add(selector, (act) => act(what, keyframes), when its words start). extra() returns more moves, measured anew each time.
 */
export function createStages({ root, scroller = null, plan, extra = () => [] }) {
  const engine = createScroll({ onMark() {}, onFrame() {}, scroller });
  const position = () => scroller?.scrollTop ?? scrollY;
  let acts = [];
  let playing = false;
  let warming = 0; // changes when a warm-up has to stop
  let size = "";

  function build() {
    for (const heading of root.querySelectorAll(".act h2")) if (!heading.ariaLabel) splitWords(heading);
    plan((name, describe, wordsFrom = 0.24) => {
      const act = root.querySelector(name);
      const animations = [];
      const follow = (node, keyframes) => {
        const animation = node.animate(keyframes, { duration: 1000, fill: "both" });
        animation.pause();
        animations.push(animation);
      };
      describe((what, keyframes) => {
        [...act.querySelectorAll(what)].forEach((node, i) => follow(node, typeof keyframes === "function" ? keyframes(i) : keyframes));
      });
      throwWords(act, wordsFrom, follow);
      acts.push({ act, animations, set: (done) => { for (const animation of animations) animation.currentTime = done * 1000; } });
    });
  }

  function measure() {
    if (!playing) return;
    warming++;
    engine.clear();
    const scroll = position();
    const top = scroller?.getBoundingClientRect().top ?? 0;
    for (const each of acts) {
      const box = each.act.getBoundingClientRect();
      each.from = box.top - top + scroll - innerHeight * 0.5;
      each.to = box.bottom - top + scroll - innerHeight;
      each.now = undefined;
    }
    engine.use([], [...acts, ...extra()]);
    if (root.dataset.ready !== "yes") warmUp();
  }

  /** The first time a browser draws a kind of gradient it stops to prepare for it, up to half a second. So each
      scene is drawn once, too faint to see, before the reader gets there. */
  async function warmUp() {
    const turn = warming;
    const start = position();
    await document.fonts.ready;
    await new Promise((resolve) => { setTimeout(resolve, 250); });
    for (const each of acts) {
      if (each.from - position() < innerHeight * 0.5) continue; // about to be seen anyway
      const stage = each.act.querySelector(".stage");
      for (const moment of [0.36, 0.66]) { // between them, everything in the scene is showing
        if (turn !== warming || Math.abs(position() - start) > 4) return;
        stage.style.width = `${each.act.offsetWidth}px`;
        stage.classList.add("warming");
        each.set(moment);
        await frames(3);
        stage.classList.remove("warming");
        stage.style.width = "";
        if (playing) each.set(each.now ?? 0);
      }
    }
    root.dataset.ready = "yes";
  }

  const resized = () => { // phones also resize when their address bar hides
    const now = `${document.documentElement.clientWidth} ${root.offsetHeight}`;
    if (now !== size) measure();
    size = now;
  };

  return {
    measure,
    start() {
      if (playing || reduced.matches) return;
      playing = true;
      build();
      size = "";
      resized();
      addEventListener("resize", resized);
    },
    stop() {
      playing = false;
      warming++;
      removeEventListener("resize", resized);
      engine.clear();
      for (const { animations } of acts) for (const animation of animations) animation.cancel();
      acts = [];
    },
  };
}
