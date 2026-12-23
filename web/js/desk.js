// What moves on the home page. Everything follows the reader's scrolling; only the first notes in view
// are dealt by themselves, once, when the page opens.

import { progress } from "./core/pace.js";
import { at, createStages } from "./stage.js";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const find = (id) => document.getElementById(id);

function plan(add) {
  add("#act-lamp", (act) => {
    act(".dusk", [{ offset: 0, opacity: 0 }, { offset: 0.03, opacity: 0 }, { offset: 0.2, opacity: 1 }, { offset: 1, opacity: 1 }]);
    act(".lamp", [at(0, "translateY(-130cqw)"), at(0.12, "translateY(-130cqw)"), at(0.3, "translateY(3cqw)"), at(0.34, "none"), at(0.44, "none"), at(0.52, "rotate(7deg)"), at(0.64, "rotate(-5deg)"), at(0.76, "rotate(3deg)"), at(0.86, "none"), at(1, "none")]);
    act(".chain", [at(0, "none"), at(0.36, "none"), at(0.43, "translateY(5cqw)"), at(0.47, "none"), at(1, "none")]);
    const lit = [{ offset: 0, opacity: 0 }, { offset: 0.43, opacity: 0 }, { offset: 0.44, opacity: 0.8 }, { offset: 0.46, opacity: 0.2 }, { offset: 0.48, opacity: 1 }, { offset: 1, opacity: 1 }];
    act(".beam", lit);
    act(".glass-bulb", lit);
    act(".night-page", [{ offset: 0, opacity: 0 }, { offset: 0.3, opacity: 0.12 }, { offset: 0.43, opacity: 0.12 }, { offset: 0.48, opacity: 1 }, { offset: 1, opacity: 1 }]);
  }, 0.5); // pale words, so they wait for the dark
  add("#act-plane", (act) => {
    act(".flat", [at(0, "translateY(60cqw) rotate(12deg)", { opacity: 1 }), at(0.24, "none", { opacity: 1 }), at(0.46, "scale(.7) rotate(50deg)", { opacity: 1 }), at(0.5, "scale(.6) rotate(62deg)", { opacity: 0 }), at(1, "scale(.6) rotate(62deg)", { opacity: 0 })]);
    act(".half", (i) => [at(0, "none"), at(0.26, "none"), at(0.46, `rotateY(${i ? -78 : 78}deg)`), at(1, `rotateY(${i ? -78 : 78}deg)`)]);
    act(".plane", [at(0, "translate(0, 8cqw) rotate(10deg) scale(.7)", { opacity: 0 }), at(0.45, "translate(0, 8cqw) rotate(10deg) scale(.7)", { opacity: 0 }), at(0.5, "translate(0, 8cqw) rotate(4deg) scale(.95)", { opacity: 1 }),
      at(0.62, "translate(-34cqw, 26cqw) rotate(16deg)", { opacity: 1 }), at(0.74, "translate(-6cqw, 6cqw) rotate(-22deg) scale(1.1)", { opacity: 1 }), at(0.92, "translate(38cqw, -34cqw) rotate(-14deg) scale(.7)", { opacity: 1 }), at(1, "translate(38cqw, -34cqw) rotate(-14deg) scale(.7)", { opacity: 1 })]);
    act(".trail", [{ offset: 0, clipPath: "inset(0 100% 0 0)" }, { offset: 0.62, clipPath: "inset(0 100% 0 0)" }, { offset: 0.92, clipPath: "inset(0 0 0 0)" }, { offset: 1, clipPath: "inset(0 0 0 0)" }]);
  }, 0.1);
}

export function createDesk() {
  const [home, hero, capsule] = [find("home"), find("hero"), find("capsule")];
  let showing = false;
  let fresh = false; // the page was just opened, so its first notes are dealt

  /** A note lands from below, tilted, and then its pin goes in. */
  function land(card, i, done) {
    const [page, tack] = [card.firstChild, card.querySelector(".tack")];
    const flat = 1 - (1 - Math.min(1, done / 0.8)) ** 3;
    const side = i % 2 ? 1 : -1;
    page.style.transform = done < 1 ? `translate(${side * 60 * (1 - flat)}px, ${90 * (1 - flat)}px) rotate(${side * 16 * (1 - flat)}deg)` : "";
    const pin = progress(done, 0.75, 1);
    if (!tack) return;
    tack.style.transform = done < 1 ? `translateY(${-26 * (1 - pin)}px) scale(${1.8 - 0.8 * pin})` : "";
    tack.style.opacity = done < 1 ? pin : "";
  }

  function moves() {
    const scroll = home.scrollTop;
    const room = home.scrollHeight - home.clientHeight;
    const list = [
      { from: 0, to: hero.offsetHeight, set(done) { // the sheet goes back into the machine
        find("blank").style.transform = done ? `translateY(${done * 62}%)` : "";
        hero.querySelector(".ribs").style.transform = done ? `translateY(${done * 40}px)` : "";
      } },
      { from: 0, to: room, set: (done) => capsule.style.setProperty("--ride", done.toFixed(4)) },
    ];
    [...document.querySelectorAll("#letters li")].forEach((card, i) => {
      const top = card.getBoundingClientRect().top + scroll;
      if (top < innerHeight) return land(card, i, 1); // seen without scrolling, so it is simply there
      list.push({ from: top - innerHeight, to: top - innerHeight * 0.62, set: (done) => land(card, i, done) });
    });
    return list;
  }

  const stages = createStages({ root: find("after"), scroller: home, plan, extra: moves });

  function deal() {
    fresh = false;
    const ease = "cubic-bezier(.2,.8,.3,1)";
    find("blank").animate([{ transform: "translateY(100%)" }, { transform: "translateY(0)" }], { duration: 800, easing: "steps(9)" });
    [...document.querySelectorAll("#letters li")].filter((card) => card.getBoundingClientRect().top < innerHeight).forEach((card, i) => {
      const side = i % 2 ? 1 : -1;
      const timing = { duration: 520, delay: 150 + Math.min(i, 9) * 75, easing: ease, fill: "backwards" };
      card.animate([{ transform: `translate(${side * 50}px, 50vh) rotate(${side * 20}deg)` }, { transform: "none" }], timing);
      card.querySelector(".tack")?.animate([{ transform: "translateY(-26px) scale(1.8)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 160, delay: timing.delay + 430, easing: "ease-in", fill: "backwards" });
    });
  }

  return {
    open() {
      showing = fresh = true;
      home.scrollTop = 0;
    },
    /** The list was drawn, perhaps again. */
    listed() {
      if (!showing || reduced.matches) return;
      stages.start();
      stages.measure();
      if (fresh) deal();
    },
    close() {
      showing = false;
      stages.stop();
    },
  };
}
