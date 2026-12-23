// The five scenes of the key guide, moved by the reader's scrolling, and the numbered keys that jump to them.

import { element } from "./dom.js";
import { at, createStages } from "./stage.js";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const steps = [...document.querySelectorAll(".steps .act")];
const dock = document.querySelector(".dock");

function plan(add) {
  add("#step-1", (act) => {
    const talk = [0.35, 1, 0.5, 0.9, 0.3, 1, 0.6, 0.85, 0.4];
    act(".reed", (i) => talk.map((_, k) => at(k / (talk.length - 1), `scaleY(${talk[(k + i * 2) % talk.length]})`)));
    act(".tape", [at(0, "translateX(-102%)"), at(0.3, "translateX(-102%)"), at(0.8, "translateX(0)"), at(1, "translateX(0)")]);
    act(".dial-knob", (i) => [at(0, "rotate(-120deg)"), at(0.7, `rotate(${i ? 90 : 40}deg)`), at(1, `rotate(${i ? 90 : 40}deg)`)]);
  }, 0.1);
  add("#step-2", (act) => {
    act(".handle", [at(0, "none"), at(0.25, "none"), at(0.36, "rotate(80deg) scale(.94)"), at(0.5, "none"), at(1, "none")]);
    act(".door", [at(0, "rotateY(0deg)"), at(0.34, "rotateY(0deg)", { easing: "ease-in-out" }), at(0.72, "rotateY(-84deg)"), at(0.84, "rotateY(-72deg)"), at(1, "rotateY(-72deg)")]);
    act(".hanging", [at(0, "none"), at(0.4, "rotate(-16deg)"), at(0.55, "rotate(13deg)"), at(0.68, "rotate(-9deg)"), at(0.8, "rotate(5deg)"), at(0.9, "none"), at(1, "none")]);
  }, 0.1);
  add("#step-3", (act) => {
    act(".plate", [at(0, "none"), at(0.2, "none"), at(0.27, "translateY(3cqw) scale(.98)"), at(0.34, "none"), at(1, "none")]);
    act(".cut-key", [at(0, "translateX(-110cqw) rotate(-30deg)"), at(0.27, "translateX(-110cqw) rotate(-30deg)", { easing: "ease-out" }), at(0.42, "none"), at(1, "none")]);
    act(".teeth", [at(0, "scaleX(0)"), at(0.48, "scaleX(0)"), at(0.78, "scaleX(1)"), at(1, "scaleX(1)")]);
    act(".wheel", [at(0, "translateX(-40cqw) rotate(0deg)", { opacity: 0 }), at(0.42, "translate(-40cqw, 30cqw) rotate(0deg)", { opacity: 0 }), at(0.48, "translateX(-40cqw) rotate(180deg)", { opacity: 1 }), at(0.78, "rotate(1300deg)", { opacity: 1 }), at(0.86, "translate(30cqw, 20cqw) rotate(1500deg)", { opacity: 0 }), at(1, "translate(30cqw, 20cqw) rotate(1500deg)", { opacity: 0 })]);
    act(".tag", [at(0, "rotate(40deg)"), at(0.4, "rotate(40deg)"), at(0.52, "rotate(-20deg)"), at(0.64, "rotate(22deg)"), at(0.76, "rotate(-2deg)"), at(0.86, "rotate(7deg)"), at(1, "rotate(7deg)")]);
  }, 0.1);
  add("#step-4", (act) => {
    act(".ticket", [at(0, "translateX(90cqw) rotate(20deg)"), at(0.3, "none"), at(0.58, "none"), at(0.6, "translateY(2cqw)"), at(0.66, "none"), at(1, "none")]);
    act(".stamper", [at(0, "translateY(-130cqw) rotate(16deg)"), at(0.38, "translateY(-50cqw) rotate(10deg)", { easing: "ease-in" }), at(0.58, "none"), at(0.66, "none", { easing: "ease-in" }), at(0.86, "translateY(-130cqw) rotate(-14deg)"), at(1, "translateY(-130cqw) rotate(-14deg)")]);
    act(".ticket em", [{ offset: 0, opacity: 0 }, { offset: 0.579, opacity: 0 }, { offset: 0.58, opacity: 0.85 }, { offset: 1, opacity: 0.85 }]);
  }, 0.1);
  add("#step-5", (act) => {
    act(".plug", [at(0, "translateX(-60cqw) rotate(-14deg)"), at(0.2, "translateX(-36cqw) rotate(-8deg)"), at(0.5, "translateX(-12cqw)", { easing: "ease-in" }), at(0.64, "translateX(1cqw)"), at(0.68, "none"), at(1, "none")]);
    act(".socket", [at(0, "none"), at(0.63, "none"), at(0.66, "translateX(1.6cqw)"), at(0.7, "none"), at(1, "none")]);
  }, 0.1);
}

const stages = createStages({ root: document.getElementById("steps"), plan });

/** Goes to a step with its scene finished. */
export function goToStep(number, smooth = true) {
  const step = steps[number - 1];
  const top = reduced.matches ? step.offsetTop - 16 : step.offsetTop + step.offsetHeight - innerHeight;
  scrollTo({ top, behavior: smooth && !reduced.matches ? "smooth" : "auto" });
}

const keys = steps.map((step, i) => {
  const key = element("button", "", i + 1);
  key.type = "button";
  key.addEventListener("click", () => goToStep(i + 1));
  return key;
});

/** Marks the finished steps, on the page and on the keys. */
export function tick(...done) {
  for (const number of done) steps[number - 1].classList.add("done");
  steps.forEach((step, i) => {
    const isDone = step.classList.contains("done");
    keys[i].classList.toggle("done", isDone);
    keys[i].setAttribute("aria-label", `Step ${i + 1}: ${step.querySelector("h2").ariaLabel ?? step.querySelector("h2").textContent}${isDone ? ", done" : ""}`);
  });
}

document.getElementById("jumps").append(...keys);
tick();
const fit = () => document.documentElement.style.setProperty("--dock", `${dock.offsetHeight}px`);
fit();
new ResizeObserver(() => { fit(); stages.measure(); }).observe(dock);
stages.start();
