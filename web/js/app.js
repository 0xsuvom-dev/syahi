import { APP_NAME } from "./app-info.js";
import { applyOperations, InvalidEdit } from "./core/chart-edit.js";
import { createHistory } from "./core/history.js";
import * as L from "./core/letter.js";
import { addVoiceInk } from "./core/voice-ink.js";
import { listenForHold } from "./hold.js";
import { listenForTyping } from "./keyboard.js";
import { sentence } from "./messages.js";
import { createPage } from "./page.js";
import { askForMicrophone, createRecorder } from "./recorder.js";
import * as server from "./server.js";
import { createSession } from "./session.js";
import { createSounds } from "./sounds.js";
import { createSaver, openLast } from "./store.js";
import { paintDark, paintMachine, paintPaper } from "./texture.js";
import { WAV_RATE } from "./wav.js";

const LAMP_HOLD = 500; // milliseconds
const PAPER_NAMES = { cream: "Cream", ivory: "Ivory", grey: "Grey" };
const INK_NAMES = { black: "Black", blue: "Blue-black", brown: "Brown" };

const find = (id) => document.getElementById(id);
const on = (id, action) => find(id).addEventListener("click", action);
const touch = matchMedia("(hover: none)").matches;
const root = document.documentElement;

for (const node of document.querySelectorAll("[data-app-name]")) node.textContent = APP_NAME;

const say = (text) => { find("status").textContent = text; };
/** A small message that never hides news about a recording. */
const note = (text) => { if (session.state === "idle") say(text); };

// Settings, kept in this browser

const settings = { sounds: true, strike: true, ...JSON.parse(localStorage.getItem("syahi.settings") ?? "{}") };
const sounds = createSounds();
function applySettings() {
  sounds.muted = !settings.sounds;
  localStorage.setItem("syahi.settings", JSON.stringify(settings));
}
for (const name of ["sounds", "strike"]) {
  const box = find(`set-${name}`);
  box.checked = settings[name];
  box.addEventListener("change", () => {
    settings[name] = box.checked;
    applySettings();
  });
}
applySettings();

// The letter

const page = createPage({
  roll: find("roll"),
  letter: find("letter"),
  texture: find("texture"),
  capsule: find("capsule"),
  guide: find("guide"),
  dark: find("dark"),
}, {
  strike: (count) => { if (count % 3 === 0) quietly("key", 0.5); },
  feed: () => quietly("feed", 0.6),
});
const saver = createSaver(() => say("This browser isn't saving your letter. Leave private browsing, or free some space."));
let history = null;
let rang = false; // the bell rings once a line

const talking = () => ["starting", "listening"].includes(session.state);
const quietly = (kind, loudness) => { if (!talking()) sounds.play(kind, loudness); }; // not into the recording

let painted = {};
function dress({ paper, ink, voiceInkOn }) {
  if (painted.paper !== paper || painted.width !== innerWidth || painted.height !== innerHeight) {
    painted = { paper, width: innerWidth, height: innerHeight };
    root.dataset.paper = paper;
    const rod = find("roll").getBoundingClientRect().bottom;
    paintPaper(find("texture"), paper);
    paintMachine(find("machine"), paper);
    paintDark(find("dark"), rod);
  }
  root.dataset.ink = ink;
  const voice = voiceInkOn ? "on" : "off";
  if (root.dataset.voice !== voice) {
    root.dataset.voice = voice;
    find("voice").setAttribute("aria-pressed", voiceInkOn);
    page.resize(); // pauses take up room, so the lines have moved
  }
  find("paper").setAttribute("aria-label", `Paper: ${PAPER_NAMES[paper]}. Change paper`);
  find("ink").setAttribute("aria-label", `Ink: ${INK_NAMES[ink]}. Change ink`);
}

function refresh() {
  const letter = history.current;
  dress(letter.style);
  const length = L.letterLength(letter);
  find("count").textContent = `${length.toLocaleString("en")} / ${L.FULL_LENGTH.toLocaleString("en")}`;
  find("undo").disabled = !history.canUndo;
  find("redo").disabled = !history.canRedo;
  document.title = L.isBlank(letter) ? APP_NAME : `${L.letterName(letter)} - ${APP_NAME}`;
  saver.save(letter);
}

function change(next, options) {
  selectBlock(null);
  history.change(next);
  page.show(next, options);
  refresh();
}

/** After undo or redo. A selected block stays selected if it is still there. */
function travel(moved) {
  if (!moved) return;
  forgetQuestion();
  const id = page.selected;
  const stays = history.current.blocks.some((block) => block.id === id);
  if (!stays) selectBlock(null);
  page.show(history.current, { stay: stays });
  refresh();
}
const undo = () => travel(history.undo());
const redo = () => travel(history.redo());

function type(text) {
  selectBlock(null);
  history.change(L.typeText(history.current, text), { typing: text.length === 1 && text !== "\n" });
  const { newLine, nearEdge } = page.typed(history.current);
  refresh();
  note("");
  if (text === "\n") quietly("return");
  else {
    quietly(text === " " ? "space" : "key");
    if (newLine) quietly("feed");
    if (nearEdge && !rang) quietly("bell");
  }
  rang = nearEdge;
}

function backspace() {
  const next = (settings.strike ? L.strikeLast : L.eraseLast)(history.current);
  if (next === history.current) return;
  history.change(next, { typing: true });
  page.typed(next);
  refresh();
  quietly("key", 0.8);
}

// Selecting a block. A selected flowchart listens for changes.

const remove = find("remove");
let asked = null; // { id, command, question } while a flowchart's question waits for an answer

function forgetQuestion() {
  if (asked) page.setNote(asked.id, null);
  asked = null;
}

const findBlock = (id) => history.current.blocks.find((block) => block.id === id);
const selectedChart = () => {
  const block = findBlock(page.selected);
  return block?.type === "diagram" ? block : null;
};

function selectBlock(id) {
  if (!id && !page.selected) return;
  if (id !== page.selected) forgetQuestion();
  const node = page.select(id);
  remove.hidden = !node;
  if (node) node.append(remove);
  const chart = selectedChart();
  find("capsule-label").textContent = chart ? "editing" : APP_NAME.toLowerCase();
  find("talk").textContent = chart ? "Hold to change it" : "Hold to talk";
  if (!node) return;
  note(chart ? `Hold and say a change, like "${exampleBox(chart)} ke baad testing add karo".` : "");
  find("announce").textContent = `Selected. ${L.describeBlock(findBlock(id))}. Press Delete to remove it${
    chart ? ", or hold to talk and say a change" : ""}.`;
}

/** A box that something can simply be added after. */
function exampleBox({ nodes, edges }) {
  const arrowsFrom = ({ id }) => edges.filter((edge) => edge.from === id).length;
  return (nodes.find((box) => arrowsFrom(box) === 1) ?? nodes.find((box) => !arrowsFrom(box)) ?? nodes[0]).label;
}

function chooseTarget() {
  const chart = selectedChart();
  return chart && { chart, previous: asked && { command: asked.command, question: asked.question } };
}

/** Apply a spoken change as one undo step. Returns the message to show. */
function editChart({ chart, previous }, { operations, question }, transcript) {
  const block = findBlock(chart.id);
  if (!block) return "chart-gone";
  const ask = (text) => {
    // Keep the first command, so an answer to a second question still makes sense.
    asked = { id: block.id, command: previous ? `${previous.command} (${transcript})` : transcript, question: text };
    if (page.selected !== block.id) selectBlock(block.id);
    page.setNote(block.id, text);
    find("announce").textContent = text;
    return "asked";
  };
  if (question) return ask(question);
  if (!operations.length) return "no-change";
  let next;
  try {
    next = applyOperations(block, operations);
  } catch (error) {
    if (!(error instanceof InvalidEdit)) throw error;
    return error.question ? ask(error.question) : "bad-edit";
  }
  forgetQuestion();
  history.change(L.replaceBlock(history.current, next));
  page.show(history.current, { stay: true });
  refresh();
  quietly("key", 0.6);
  find("announce").textContent = `Changed. ${L.describeBlock(next)}`;
  return "edited";
}

function moveSelection(step) {
  const ids = history.current.blocks.map((block) => block.id);
  const at = page.selected ? ids.indexOf(page.selected) + step : ids.length - 1;
  selectBlock(ids[at] ?? (step < 0 ? ids[0] : null));
}

function removeSelected() {
  if (!page.selected) return;
  change(L.deleteBlock(history.current, page.selected));
  note("Removed. Undo brings it back.");
  if (!touch) find("keys").focus({ preventScroll: true });
}
remove.addEventListener("click", (event) => {
  event.stopPropagation();
  removeSelected();
});

find("roll").addEventListener("click", ({ target }) => {
  if (!getSelection().isCollapsed) return; // selecting words to copy
  const block = target.closest(".block");
  selectBlock(block && block.dataset.id !== page.selected ? block.dataset.id : null);
  if (!block || !touch) find("keys").focus({ preventScroll: true });
});

// Recording

const needle = find("needle");
const pointNeedle = (level) => { needle.style.transform = `rotate(${-55 + level * 110}deg)`; };
pointNeedle(0);

const session = createSession({
  recorder: createRecorder({ onLevel: pointNeedle }),
  server,
  onState(state, message) {
    if (state === "starting") page.finish();
    if (state !== "listening") pointNeedle(0);
    if (state !== "idle" || message) say(sentence(state, message));
    document.body.dataset.state = state;
    find("retry").hidden = find("discard").hidden = state !== "failed";
    find("talk").hidden = state === "failed";
  },
  chooseTarget,
  onEdit: editChart,
  onPieces(pieces, { words, samples }) {
    const inked = addVoiceInk(pieces, words, samples, WAV_RATE);
    change(L.addPieces(history.current, inked), { animate: true });
  },
});
on("retry", session.retry);
on("discard", session.cancel);

// Toolbar

const next = (list, value) => list[(list.indexOf(value) + 1) % list.length];

function toggleLamp() {
  const lit = document.body.dataset.lamp !== "on";
  document.body.dataset.lamp = lit ? "on" : "off";
  find("lamp").setAttribute("aria-pressed", lit);
}

on("new", () => {
  if (L.isBlank(history.current)) return note("This page is already new.");
  quietly("feed");
  change(L.createLetter(history.current.style));
  note("New page. Your last letter is saved, and Undo goes back to it.");
});
on("paper", () => {
  const paper = next(L.PAPERS, history.current.style.paper);
  history.change(L.setStyle(history.current, { paper }));
  refresh();
  note(`${PAPER_NAMES[paper]} paper.`);
});
on("ink", () => {
  const ink = next(L.INKS, history.current.style.ink);
  history.change(L.setStyle(history.current, { ink }));
  refresh();
  note(`${INK_NAMES[ink]} ink.`);
});
on("voice", () => {
  const voiceInkOn = !history.current.style.voiceInkOn;
  history.change(L.setStyle(history.current, { voiceInkOn }));
  refresh();
  note(voiceInkOn ? "Voice ink on. Louder words are darker." : "Voice ink off. The ink is even.");
});
on("lamp", toggleLamp);
on("settings", () => find("options").showModal());
on("undo", undo);
on("redo", redo);

let lampTimer = 0;
const capsule = find("capsule");
capsule.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  lampTimer = setTimeout(toggleLamp, LAMP_HOLD);
});
for (const kind of ["pointerup", "pointerleave", "pointercancel"]) {
  capsule.addEventListener(kind, () => clearTimeout(lampTimer));
}
capsule.addEventListener("contextmenu", (event) => event.preventDefault());

// A click on a button keeps the keyboard typing on the page.
find("desk").addEventListener("mousedown", (event) => {
  if (event.target.closest("button")) event.preventDefault();
});

// Opening

async function openDesk() {
  let letter = null;
  try {
    letter = await openLast();
  } catch {
    say("This browser isn't saving letters. Leave private browsing to keep them.");
  }
  history = createHistory(letter ?? L.createLetter());
  find("welcome").hidden = true;
  find("desk").hidden = false;
  await document.fonts.ready;
  await document.fonts.load('20px "Special Elite"');
  dress(history.current.style);
  page.resize();
  page.show(history.current);
  refresh();
  if (!letter && !find("status").textContent) {
    say(touch ? "Hold the button, talk, let go." : "Hold the button or Right Option (Right Alt), talk, let go. Or just type.");
  }
  addEventListener("resize", () => {
    dress(history.current.style);
    page.resize();
  });
  listenForHold(find("talk"), session);
  listenForTyping(find("keys"), {
    onText: type,
    onBackspace: backspace,
    onUndo: undo,
    onRedo: redo,
    onMove: moveSelection,
    onScroll: page.scrollBy,
    onDelete: removeSelected,
    onLeave: () => selectBlock(null),
    hasSelection: () => Boolean(page.selected),
  });
  if (!touch) find("keys").focus({ preventScroll: true });
  document.body.dataset.ready = "yes";
}

if (localStorage.getItem("syahi.welcomed")) {
  openDesk();
} else {
  find("welcome").hidden = false;
  paintPaper(find("texture"), "cream");
  on("allow", async () => {
    find("welcome-status").textContent = "";
    try {
      await askForMicrophone();
      localStorage.setItem("syahi.welcomed", "yes");
      await openDesk();
    } catch (error) {
      find("welcome-status").textContent = sentence("idle", error);
    }
  });
}
