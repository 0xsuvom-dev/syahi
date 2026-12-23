// Ink that drips from the name: three drops when the page opens, then one whenever the pointer visits.
// Never more than one at a time, and nothing moves in between.

import { element } from "./dom.js";

const FROM = [[0.31, 1], [0.93, 0.8], [0.5, 0.8]]; // under the y, the i and the a: across, down (shares of the name)
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Drops land on the top edge of `onto`, so they never run over words. */
export async function dripFrom(name, onto) {
  if (reduced.matches) return;
  name.classList.add("drips");
  let next = 0;
  let falling = false;

  async function drop() {
    if (falling || document.hidden || !name.checkVisibility()) return;
    falling = true;
    const [across, down] = FROM[next++ % FROM.length];
    const place = { left: `${across * 100}%`, top: `${down * 100}%` };
    const bead = Object.assign(element("i", "ink-drop"), { ariaHidden: "true" });
    Object.assign(bead.style, place);
    name.append(bead);
    const size = parseFloat(getComputedStyle(name).fontSize);
    const start = name.getBoundingClientRect();
    const room = (onto.getBoundingClientRect().top - start.top - start.height * down) / size;
    const fall = Math.min(2.5, Math.max(0.1, room - (onto.matches("h1") ? 0.42 : 0.2))); // in heights of the letters
    await bead.animate([
      { transform: "scale(0)" }, { transform: "scale(.8, .7)", offset: 0.35 }, { transform: "scale(1, 1.15)", offset: 0.6, easing: "cubic-bezier(.6,0,.9,.6)" },
      { transform: `translateY(${fall}em) scale(.8, 1.3)` },
    ], { duration: 1500, fill: "both" }).finished;
    bead.remove();
    const splash = Object.assign(element("i", "ink-splash"), { ariaHidden: "true" });
    Object.assign(splash.style, place, { marginTop: `${fall + 0.2}em` });
    name.append(splash);
    await splash.animate([{ transform: "scale(.2)" }, { transform: "scale(1)", offset: 0.12 }, { transform: "scale(1)", opacity: 1, offset: 0.4 }, { transform: "scale(1.1)", opacity: 0 }],
      { duration: 1600, easing: "ease-out" }).finished;
    splash.remove();
    falling = false;
  }

  name.addEventListener("pointerenter", drop);
  await document.fonts.ready;
  await wait(900);
  for (let i = 0; i < 3; i++) {
    await drop();
    await wait(700);
  }
}
