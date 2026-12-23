// The record beside the name on the sign-in page. Browsers allow sound only after the reader has clicked
// or typed, so the tune starts then, softly, unless they turned it off last time.

import { makeTune } from "./core/tune.js";

const RATE = 24_000;
const LOUDNESS = 0.55;
const CHOICE = "syahi.music";

export function createMusic(button) {
  let audio = null;
  let volume = null;
  let on = false;

  async function prepare() {
    audio = new AudioContext();
    volume = audio.createGain();
    volume.gain.value = 0;
    volume.connect(audio.destination);
    const sides = await makeTune(RATE, Math.random, () => new Promise((resolve) => { setTimeout(resolve); }));
    const buffer = audio.createBuffer(2, sides[0].length, RATE);
    sides.forEach((samples, i) => buffer.copyToChannel(samples, i));
    const record = audio.createBufferSource();
    Object.assign(record, { buffer, loop: true });
    record.connect(volume);
    record.start();
  }

  let ready = null;
  async function turn(wanted) {
    on = wanted;
    button.setAttribute("aria-pressed", on);
    button.title = on ? "Music is on" : "Music is off";
    if (!on && !audio) return;
    ready ??= prepare();
    if (on) audio.resume().catch(() => {});
    await ready;
    const now = audio.currentTime;
    volume.gain.cancelScheduledValues(now);
    volume.gain.setTargetAtTime(on ? LOUDNESS : 0, now, on ? 0.9 : 0.12);
    if (!on) setTimeout(() => { if (!on) audio.suspend(); }, 700);
  }

  button.addEventListener("click", () => {
    localStorage.setItem(CHOICE, on ? "off" : "on");
    turn(!on);
  });

  const first = (event) => {
    if (event.key === "Escape") return; // browsers don't count it
    for (const kind of ["click", "keydown"]) document.removeEventListener(kind, first, true);
    if (!button.contains(event.target) && localStorage.getItem(CHOICE) !== "off") turn(true);
  };
  for (const kind of ["click", "keydown"]) document.addEventListener(kind, first, true);
  document.addEventListener("visibilitychange", () => {
    if (audio && on) document.hidden ? audio.suspend() : audio.resume();
  });
}
