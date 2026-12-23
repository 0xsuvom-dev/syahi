// The show beside "Make an account": real-looking things that the reader's scrolling presses, spills,
// pins, unlocks and seals. Every scene is an "act" that stays in view while it plays.

import { seeded } from "./core/random.js";
import { element, svg } from "./dom.js";
import { at, createStages } from "./stage.js";
import { drawStamp } from "./stamps.js";

const find = (id) => document.getElementById(id);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const LETTERS = 5;

let stages = null;

// Things that are easier to make here than in HTML

function buildHammers() {
  const basket = document.querySelector(".basket");
  basket.replaceChildren(...[..."NOTES"].map((letter, i) => {
    const bar = element("div", "hammer");
    bar.style.setProperty("--lean", `${(i - (LETTERS - 1) / 2) * 14}deg`);
    const arm = element("div", "arm");
    arm.append(element("i", "slug", letter));
    bar.append(arm);
    return bar;
  }));
}

/** An ink blot: round in the middle, with splashes thrown out of it. */
function blotPath() {
  const random = seeded("blot");
  const count = 34;
  const points = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2;
    const reach = i % 2 ? 58 + random() * 10 : 68 + random() ** 2 * 30;
    return [100 + Math.cos(angle) * reach, 100 + Math.sin(angle) * reach];
  });
  const half = (a, b) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
  let path = `M${half(points.at(-1), points[0])}`;
  points.forEach((point, i) => { path += `Q${point.map((n) => n.toFixed(1)).join(" ")} ${half(point, points[(i + 1) % count])}`; });
  for (let i = 0; i < 12; i++) {
    const angle = random() * Math.PI * 2;
    const away = 88 + random() * 9;
    const size = 0.8 + random() * 2.4;
    path += `M${(100 + Math.cos(angle) * away - size).toFixed(1)} ${(100 + Math.sin(angle) * away).toFixed(1)}a${size} ${size} 0 1 0 ${size * 2} 0a${size} ${size} 0 1 0 ${-size * 2} 0`;
  }
  return `${path}Z`;
}

function build() {
  buildHammers();
  document.querySelector(".blot").append(svg("svg", { viewBox: "0 0 200 200" }, svg("path", { d: blotPath() })));
  document.querySelector(".wax").append(drawStamp({ kind: "seal", date: 0 }));
  for (const id of ["to-form", "back-to-form"]) {
    find(id).addEventListener("click", () => {
      scrollTo({ top: 0, behavior: reduced.matches ? "auto" : "smooth" });
      find("email").focus({ preventScroll: true });
    });
  }
  // On a phone the form scrolls away, so a button leads back to it until the last one is in view.
  const inView = new Map();
  const watcher = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) inView.set(target.id, isIntersecting);
    find("back-to-form").hidden = [...inView.values()].includes(true) || !document.body.classList.contains("selling");
  }, { threshold: 0.95 });
  for (const id of ["go", "to-form"]) watcher.observe(find(id));
}

// What moves. In each act, 0 is when it comes into view and 1 is when it leaves.

function plan(add) {
  add("#act-talk", (act) => {
    act(".cap", [at(0, "translateY(0) scale(1)"), at(0.36, "translateY(0) scale(1)"), at(0.44, "translateY(4%) scale(.93)"), at(0.86, "translateY(4%) scale(.93)"), at(0.93, "translateY(0) scale(1)"), at(1, "translateY(0) scale(1)")]);
    act(".glow", [{ offset: 0, opacity: 0 }, { offset: 0.4, opacity: 0 }, { offset: 0.46, opacity: 1 }, { offset: 0.86, opacity: 1 }, { offset: 0.92, opacity: 0 }, { offset: 1, opacity: 0 }]);
    const swings = [-54, 20, -18, 48, 2, 54, -10, 38, -30, 50, -54];
    act(".hand", [at(0, "rotate(-54deg)"), ...swings.map((turn, i) => at(0.42 + i * 0.048, `rotate(${turn}deg)`)), at(1, "rotate(-54deg)")]);
    act(".ring", (i) => {
      const from = 0.44 + i * 0.12;
      return [at(0, "scale(.7)", { opacity: 0 }), at(from, "scale(.7)", { opacity: 0 }), at(from + 0.02, "scale(.75)", { opacity: 0.8 }), at(from + 0.24, "scale(1.75)", { opacity: 0 }), at(1, "scale(1.75)", { opacity: 0 })];
    });
    act(".thing", [at(0, "perspective(900px) rotateX(38deg) scale(.7)"), at(0.26, "perspective(900px) rotateX(0deg) scale(1)"), at(1, "perspective(900px) rotateX(0deg) scale(1)")]);
  }, 0.02); // beside the form, this one is on screen from the start

  add("#act-type", (act) => {
    const strike = (i) => 0.34 + i * 0.115;
    act(".arm", (i) => [at(0, "rotateX(-106deg)"), at(strike(i) - 0.06, "rotateX(-106deg)", { easing: "ease-in" }), at(strike(i), "rotateX(0deg)", { easing: "ease-out" }), at(strike(i) + 0.075, "rotateX(-106deg)"), at(1, "rotateX(-106deg)")]);
    act(".slip span", (i) => [{ offset: 0, opacity: 0 }, { offset: strike(i) - 0.002, opacity: 0 }, { offset: strike(i), opacity: 1 }, { offset: 1, opacity: 1 }]);
    // The paper steps along so each letter lands in the middle, then slides back to be read.
    const step = (i) => `translateX(${((LETTERS - 1) / 2 - i) * 18}cqw)`;
    const moves = [at(0, step(0))];
    for (let i = 0; i < LETTERS; i++) moves.push(at(strike(i) + 0.01, step(i)), at(strike(i) + 0.05, step(Math.min(i + 1, LETTERS - 1))));
    act(".slip", [...moves, at(0.93, "translateX(0) translateY(-3cqw) scale(1.08)"), at(1, "translateX(0) translateY(-3cqw) scale(1.08)")]);
  });

  add("#act-ink", (act) => {
    act(".bottle", [at(0, "rotate(0deg)"), at(0.26, "rotate(0deg)"), at(0.42, "rotate(-118deg)"), at(0.6, "rotate(-118deg)"), at(0.68, "translateY(-90cqw) rotate(-150deg)"), at(1, "translateY(-90cqw) rotate(-150deg)")]);
    act(".cork", [at(0, "none"), at(0.18, "none"), at(0.3, "translate(34cqw, -46cqw) rotate(320deg)", { opacity: 1 }), at(0.32, "translate(38cqw, -50cqw) rotate(360deg)", { opacity: 0 }), at(1, "translate(38cqw, -50cqw) rotate(360deg)", { opacity: 0 })]);
    act(".drop", [at(0, "scale(0)"), at(0.4, "scale(0)"), at(0.46, "scale(1)", { easing: "ease-in" }), at(0.54, "translateY(44cqw) scale(1, 1.4)"), at(0.545, "translateY(44cqw) scale(0)"), at(1, "translateY(44cqw) scale(0)")]);
    act(".blot", [at(0, "scale(0)"), at(0.54, "scale(0)", { easing: "ease-out" }), at(0.59, "scale(.8)"), at(0.63, "scale(.86) rotate(4deg)", { easing: "ease-in" }), at(0.76, "scale(4) rotate(24deg)"), at(1, "scale(4) rotate(24deg)")]);
    act(".flood", [{ offset: 0, opacity: 0 }, { offset: 0.69, opacity: 0 }, { offset: 0.76, opacity: 1 }, { offset: 1, opacity: 1 }]);
  }, 0.77); // the words are pale, so they wait for the ink

  add("#act-cards", (act) => {
    const fly = (from, land, when) => [at(0, from, { opacity: 0 }), at(when - 0.1, from, { opacity: 1, easing: "cubic-bezier(.2,.8,.3,1)" }), at(when, `${land} scale(1.12)`, { opacity: 1 }), at(when + 0.03, land, { opacity: 1 }), at(1, land, { opacity: 1 })];
    act(".first", fly("translate(-90cqw, -40cqw) rotate(-160deg)", "rotate(-3deg)", 0.22));
    act(".second", fly("translate(90cqw, -20cqw) rotate(190deg)", "rotate(2deg)", 0.33));
    act(".third", fly("translate(-80cqw, 60cqw) rotate(-220deg)", "rotate(-2deg)", 0.45));
    act(".new", fly("translate(60cqw, -110cqw) rotate(300deg)", "rotate(4deg)", 0.7));
    const pull = (when) => [{ offset: 0, scale: "0 1" }, { offset: when, scale: "0 1" }, { offset: when + 0.07, scale: "1 1" }, { offset: 1, scale: "1 1" }];
    act(".one", pull(0.36));
    act(".two", pull(0.48));
    act(".three", pull(0.74));
  });

  add("#act-key", (act) => {
    const inside = "translateY(-25cqw)";
    act(".brass-key", [at(0, "translateY(60cqw) rotateY(0deg)"), at(0.28, "translateY(12cqw) rotateY(0deg)"), at(0.44, `${inside} rotateY(0deg)`), at(0.62, `${inside} rotateY(180deg)`), at(1, `${inside} rotateY(180deg)`)]);
    act(".shackle", [at(0, "none"), at(0.6, "none", { easing: "ease-out" }), at(0.67, "translateY(-15cqw) rotateY(0deg)"), at(0.86, "translateY(-15cqw) rotateY(-48deg)"), at(1, "translateY(-15cqw) rotateY(-48deg)")]);
    act(".lock", [at(0, "none"), at(0.44, "none"), at(0.46, "translateY(-1.5cqw)"), at(0.49, "none"), at(0.6, "none"), at(0.64, "translateY(2cqw)"), at(0.7, "none"), at(1, "none")]);
  }, 0.44); // the key comes up through this space first

  add("#act-seal", (act) => {
    act(".note-in", [at(0, "translateY(-62cqw) rotate(-9deg)"), at(0.16, "translateY(-46cqw) rotate(-4deg)"), at(0.38, "translateY(0) rotate(0deg)"), at(1, "translateY(0) rotate(0deg)")]);
    act(".lid", [at(0, "rotateX(180deg)", { zIndex: 1 }), at(0.4, "rotateX(180deg)", { zIndex: 1 }), at(0.46, "rotateX(120deg)", { zIndex: 4 }), at(0.54, "rotateX(0deg)", { zIndex: 4 }), at(1, "rotateX(0deg)", { zIndex: 4 })]);
    act(".stamper", [at(0, "translateY(-120cqw) rotate(16deg)"), at(0.52, "translateY(-80cqw) rotate(10deg)", { easing: "ease-in" }), at(0.65, "translateY(0) rotate(0deg)"), at(0.72, "translateY(0) rotate(0deg)", { easing: "ease-in" }), at(0.86, "translateY(-120cqw) rotate(-14deg)"), at(1, "translateY(-120cqw) rotate(-14deg)")]);
    act(".wax", [at(0, "scale(1.3)", { opacity: 0 }), at(0.649, "scale(1.3)", { opacity: 0 }), at(0.65, "scale(.92)", { opacity: 1 }), at(0.7, "scale(1)", { opacity: 1 }), at(1, "scale(1)", { opacity: 1 })]);
    act(".envelope", [at(0, "rotate(0deg)"), at(0.65, "rotate(0deg)"), at(0.665, "translateY(3cqw) rotate(-1.6deg)"), at(0.69, "translateY(-1cqw) rotate(1deg)"), at(0.72, "none"), at(1, "none")]);
  });
}

export function startShow() {
  if (!stages) {
    build();
    stages = createStages({ root: find("pitch"), plan });
  }
  stages.start();
}

export function stopShow() {
  stages?.stop();
  find("back-to-form").hidden = true;
}
