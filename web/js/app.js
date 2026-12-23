import { APP_NAME } from "./app-info.js";
import { applyOperations, InvalidEdit } from "./core/chart-edit.js";
import { understand } from "./core/common-sense.js";
import { createDesk } from "./desk.js";
import { dripFrom } from "./drip.js";
import { createExample } from "./core/example.js";
import { createHistory } from "./core/history.js";
import { fileName, letterText } from "./core/letter-text.js";
import * as L from "./core/letter.js";
import { addVoiceInk } from "./core/voice-ink.js";
import { saveFiles, textFile } from "./files.js";
import { listenForHold } from "./hold.js";
import { createHome } from "./home.js";
import { listenForTyping } from "./keyboard.js";
import { problem, sentence } from "./messages.js";
import { createPage } from "./page.js";
import { askForMicrophone, createRecorder } from "./recorder.js";
import * as server from "./server.js";
import { createSession } from "./session.js";
import { layOutPrint, makePicture, makeStory } from "./sheet.js";
import { createSounds } from "./sounds.js";
import { drawStamp, STAMP_NAMES } from "./stamps.js";
import { allLetters, allowSync, createSaver, forSync, openLast, openLetter, release, rememberOpen, useAccount, whenChanged, wipe } from "./store.js";
import { createSync } from "./sync.js";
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

const settings = { sounds: true, strike: true, quick: true, ...JSON.parse(localStorage.getItem("syahi.settings") ?? "{}") };
const sounds = createSounds();
function applySettings() {
  sounds.muted = !settings.sounds;
  localStorage.setItem("syahi.settings", JSON.stringify(settings));
}
for (const name of ["sounds", "strike", "quick"]) {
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
const saver = createSaver(() => say("This browser isn't saving your note. Leave private browsing, or free some space."));
let history = null;
let saved = null; // the letter as last handed to the saver
let writtenAt = 0;
let example = null; // the page a new account sees first. It is saved only if its contents are changed
const showsExample = () => Boolean(example) && history.current.blocks === example.blocks;
const clearExample = () => { if (showsExample()) insertLetter(L.createLetter(history.current.style)); };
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

let stamped = null;
function showStamp(stamp) {
  if (stamp === stamped) return;
  stamped = stamp;
  find("stamp").replaceChildren(...(stamp ? [drawStamp(stamp)] : []));
  find("stamp").classList.remove("landing");
}

function refresh() {
  const letter = history.current;
  dress(letter.style);
  showStamp(letter.stamp);
  find("stamp-it").setAttribute("aria-label", `Stamp: ${letter.stamp ? STAMP_NAMES[letter.stamp.kind] : "none"}. Change stamp`);
  const length = showsExample() ? 0 : L.letterLength(letter);
  find("count").textContent = `${length.toLocaleString("en")} / ${L.FULL_LENGTH.toLocaleString("en")}`;
  find("undo").disabled = !history.canUndo;
  find("redo").disabled = !history.canRedo;
  nameTab();
  if (letter !== saved && !showsExample()) {
    saver.save(letter);
    writtenAt = Date.now();
  }
  saved = letter;
}

function nameTab() {
  const { current } = history;
  document.title = view === "home" ? `Your notes - ${APP_NAME}`
    : L.isBlank(current) ? APP_NAME : `${L.letterName(current)} - ${APP_NAME}`;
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
  clearExample();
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
  clearExample();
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

// What is on the screen: "letter", "home" or "clean"

let view = "letter";
const PAGE = "#write"; // the address of a page being written, so the browser's Back button works
const desk = createDesk();

function setView(next) {
  if (next === view) return;
  selectBlock(null);
  page.finish();
  view = next;
  document.body.dataset.view = view;
  const atHome = view === "home";
  if (atHome && document.body.dataset.lamp === "on") toggleLamp();
  if (atHome) showAccount();
  find("home").hidden = !atHome;
  if ((location.hash === PAGE) === atHome) location.hash = atHome ? "" : PAGE;
  nameTab();
  note("");
  if (atHome) {
    desk.open();
    home.open();
  } else desk.close();
  if (atHome) return;
  if (!touch) find("keys").focus({ preventScroll: true });
}
addEventListener("hashchange", () => {
  if ((location.hash === PAGE) === (view === "home")) setView(location.hash === PAGE ? "letter" : "home");
});

/** Put another letter in the machine. Undo stays within one letter. */
function insertLetter(letter) {
  selectBlock(null);
  const before = history.current;
  saver.flush().then(() => { if (before.id !== history.current.id) release(before.id); });
  history = createHistory(letter);
  saved = L.isBlank(letter) ? null : letter;
  dress(letter.style);
  page.show(letter);
  page.resize();
  refresh();
}

/** A recording belongs to the letter it was started in. */
function recordingInTheWay() {
  if (session.state === "idle") return false;
  if (session.state === "failed") say("Retry or discard your recording first.");
  return true;
}

const home = createHome({
  part: find("home-part"),
  search: find("search"),
  list: find("letters"),
  bin: find("bin"),
  backup: find("backup"),
  restore: find("restore"),
  file: find("backup-file"),
  hold: touch ? "Hold the button and say something." : "Hold the button and say something, or start a new note.",
}, {
  say: note,
  flush: () => saver.flush(),
  current: () => history.current,
  async onOpen(id) {
    if (id === example?.id && !showsExample()) {
      if (recordingInTheWay()) return;
      insertLetter(example);
    } else if (id !== history.current.id) {
      if (recordingInTheWay()) return;
      const letter = await openLetter(id);
      if (letter === "elsewhere") return note("That note is open in another tab.");
      if (letter === "missing") return home.open();
      insertLetter(letter);
      rememberOpen(id);
    }
    setView("letter");
  },
  /** The open letter was changed here, by binning it or restoring a backup. */
  onReplaced: (letter) => insertLetter(letter ?? L.createLetter(history.current.style)),
  busy: recordingInTheWay,
  onListed: () => desk.listed(),
  example: () => example,
});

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

let forNewPage = false; // the recording was started from the list of letters

function chooseTarget() {
  forNewPage = view === "home";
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

// Keeping the account and this device the same

const STILL = 5_000; // milliseconds without a change before another device's version may take its place
const sync = createSync({
  store: forSync,
  server,
  open: {
    id: () => history?.current.id,
    flush: () => saver.flush(),
    replace(letter, before) {
      const { current } = history;
      const quiet = session.state === "idle" && saver.idle && Date.now() - writtenAt > STILL && !document.querySelector("dialog[open]");
      if (!quiet || (before && JSON.stringify(before) !== JSON.stringify(current))) return false;
      insertLetter(letter && !letter.deletedAt ? letter : L.createLetter(current.style));
      if (view !== "home") note(letter && !letter.deletedAt ? "Updated from another device." : "This note was deleted on another device.");
      return true;
    },
    fork(marked) {
      const { id, ...rest } = history.current;
      const letter = { ...rest, id: crypto.randomUUID(), ...(marked && { copy: true }) };
      saver.forget(id);
      history = createHistory(letter); // the page looks the same, so nothing is drawn again
      refresh();
      note(marked ? "This note also changed on another device. You're writing in a copy; both are in Your notes."
        : "This note was deleted on another device. Yours is kept as a new one.");
      return letter;
    },
  },
  onStatus: showSync,
  onChange() {
    clearTimeout(homeTimer);
    homeTimer = setTimeout(() => {
      clearExample();
      if (view === "home") home.refresh();
    }, 200);
  },
});
let homeTimer = 0;
whenChanged(sync.changed);

const letterCount = (count) => (count === 1 ? "1 note" : `${count} notes`);
const SYNC = {
  saved: () => "Saved to your account.",
  asking: () => "Some notes are only in this browser.",
  waiting: ({ waiting }) => `${letterCount(waiting)} on this device, waiting to be saved to your account.`,
  offline: () => "Saved on this device, waiting for internet.",
  "signed-out": () => "Saved on this device. Reload this page and sign in to save to your account.",
  "too-large": () => "One note is too big for your account, so it is on this device only. Split it in two.",
  "too-many": () => "Your account is full at 500 notes. New ones are on this device only. Delete some for ever to make room.",
  unreadable: () => "One note in your account couldn't be opened. The rest are fine.",
  "bad-request": () => "Your account couldn't take one note, so it is on this device only. Download a backup.",
  "other-account": () => "Someone else signed in to Syahi in this browser. Reload this page.",
};
function showSync({ code, waiting, asking }) {
  if (code === "saved" && asking) code = "asking";
  find("kept-words").textContent = (SYNC[code] ?? (() => "Saved on this device. Your account can't be reached; Syahi will keep trying."))({ waiting });
  find("move-letters").hidden = !asking;
  find("move-letters").textContent = `Save ${letterCount(asking)} from this browser to your account`;
  document.body.dataset.sync = code;
}

/** Letters from before syncing are sent only after a yes. */
const ASKED = () => `syahi.askedSync.${me.id}`;
async function askToMove() {
  const { asking } = await forSync.count();
  if (!asking || localStorage.getItem(ASKED())) return;
  find("moving-count").textContent = asking === 1 ? "1 note that is" : `${asking} notes that are`;
  find("moving").returnValue = "";
  find("moving").showModal();
}
async function moveLetters() {
  await allowSync();
  await sync.now();
}
find("moving").addEventListener("close", () => {
  localStorage.setItem(ASKED(), "yes");
  if (find("moving").returnValue === "yes") moveLetters();
});
on("move-letters", moveLetters);

addEventListener("online", () => { if (history) sync.now(); });
addEventListener("offline", () => { if (history) sync.report("offline"); });
document.addEventListener("visibilitychange", async () => {
  if (!history) return;
  if (!document.hidden) return sync.now();
  await saver.flush();
  sync.send(); // the tab may be about to close
});

// Recording

const needle = find("needle");
const pointNeedle = (level) => { needle.style.transform = `rotate(${-55 + level * 110}deg)`; };
pointNeedle(0);

/** Spoken commands. Each returns the code of the message to show. */
const COMMANDS = {
  undo() {
    if (!history.canUndo) return "nothing-to-undo";
    undo();
    return "undone";
  },
  redo() {
    if (!history.canRedo) return "nothing-to-redo";
    redo();
    return "redone";
  },
  "new-page"() {
    const blank = L.isBlank(history.current);
    if (blank && view === "letter") return "already-new";
    newPage();
    return blank ? "letters" : "new-page";
  },
  "delete-last"() {
    const last = history.current.blocks.at(-1);
    if (!last) return "nothing-to-remove";
    change(L.deleteBlock(history.current, last.id));
    return "removed";
  },
  async copy() {
    if (L.isBlank(history.current)) return "nothing-to-write";
    try {
      await navigator.clipboard.writeText(letterText(history.current));
      return "copied";
    } catch {
      return "copy-failed";
    }
  },
  letters() {
    setView("home");
    return "letters";
  },
  "lamp-on": () => lamp(true),
  "lamp-off": () => lamp(false),
};
function lamp(lit) {
  if ((document.body.dataset.lamp === "on") !== lit) toggleLamp();
  return lit ? "lamp-on" : "lamp-off";
}

/** Where a failure can be put right. It opens in a new tab, so the recording stays here for Retry. */
const HELP = {
  "no-key": ["/key", "Connect a key"],
  "key-refused": ["/key", "Connect a key"],
  "key-not-allowed": ["/key", "Connect a key"],
  "signed-out": ["/signin", "Sign in"],
};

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
    const [place, words] = (state === "failed" && HELP[message.code]) || [];
    find("help").hidden = !place;
    if (place) Object.assign(find("help"), { href: place, textContent: words });
  },
  chooseTarget,
  understand: (transcript, chart) => (settings.quick ? understand(transcript, chart) : null),
  onCommand(command) {
    const anywhere = ["new-page", "letters"].includes(command);
    return view === "home" && !anywhere ? "open-first" : COMMANDS[command]();
  },
  onEdit: editChart,
  onPieces(pieces, { words, samples }) {
    const inked = addVoiceInk(pieces, words, samples, WAV_RATE);
    if (forNewPage || showsExample()) insertLetter(L.createLetter(history.current.style));
    forNewPage = false;
    setView("letter");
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

function newPage() {
  if (recordingInTheWay()) return;
  const blank = L.isBlank(history.current);
  const sample = showsExample();
  if (blank && view === "letter") return note("This page is already new.");
  if (!blank) {
    quietly("feed");
    insertLetter(L.createLetter(history.current.style));
  }
  setView("letter");
  note(blank || sample ? "" : "New note. Your last one is in Your notes.");
}
on("new", newPage);
on("home-new", newPage);
on("end-new", newPage);
on("open-home", () => setView("home"));
on("stamp-it", () => {
  const kinds = [null, ...L.STAMPS];
  const kind = next(kinds, history.current.stamp?.kind ?? null);
  selectBlock(null);
  history.change(L.setStamp(history.current, kind));
  refresh();
  note(kind ? `${STAMP_NAMES[kind]}.` : "No stamp.");
  if (!kind) return;
  page.showTop();
  find("stamp").classList.add("landing");
  quietly("return", 0.8);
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

// The account

let me = null; // { id, email, key, today }; key is null or { last4 }
const ACCOUNT = "syahi.account"; // the ID of whoever is signed in, so other tabs notice a change

function showAccount() {
  find("account-email").textContent = me.email ?? "";
  find("account-key").textContent = me.key ? `Groq key ending in ${me.key.last4}` : "No Groq key connected";
  find("account-today").textContent = me.today === undefined ? ""
    : `${me.today} ${me.today === 1 ? "recording" : "recordings"} today. Groq's free plan allows about 100 a day.`;
  find("replace-key").textContent = me.key ? "Replace key" : "Connect a key";
  find("remove-key").hidden = !me.key;
  for (const part of ["email", "key", "today"]) find(`menu-${part}`).textContent = find(`account-${part}`).textContent;
  find("menu-guide").textContent = find("replace-key").textContent;
  find("initial").textContent = [...(me.email ?? "") || "?"][0];
}
async function refreshAccount() {
  me = { ...me, ...await server.me() };
  showAccount();
}
const tell = (id, text) => { find(id).textContent = text; };

const openSettings = () => {
  tell("account-problem", "");
  showAccount();
  find("options").showModal();
  refreshAccount().catch((error) => tell("account-problem", problem(error)));
};
on("settings", openSettings);
on("menu-settings", () => {
  find("profile-menu").hidePopover();
  openSettings();
});
on("menu-out", () => { // Settings shows how it goes
  find("profile-menu").hidePopover();
  openSettings();
  leave(false);
});
find("profile-menu").addEventListener("toggle", ({ newState }) => {
  if (newState === "open") refreshAccount().catch(() => {});
});
on("remove-key", async () => {
  try {
    await server.removeKey();
    me.key = null;
    showAccount();
    tell("account-problem", "Removed from Syahi. You can also delete it at console.groq.com/keys.");
  } catch (error) {
    tell("account-problem", problem(error));
  }
});

/** Signing out removes this device's copies, so first make sure the account has them all. */
async function leave(everywhere, anyway = false) {
  if (session.state !== "idle") return tell("account-problem", "Finish or discard your recording first.");
  tell("account-problem", "Signing out…");
  tell("unsent-problem", "");
  try {
    await saver.flush();
    const unsent = await sync.now();
    if (unsent && !anyway) {
      find("options").close();
      find("unsent-count").textContent = `${letterCount(unsent)} not in your account yet`;
      find("unsent-anyway").onclick = () => leave(everywhere, true);
      return find("unsent").showModal();
    }
    await server.signOut(everywhere);
    await forget();
    location.replace("/signin");
  } catch (error) {
    tell("account-problem", problem(error));
    tell("unsent-problem", problem(error));
  }
}
async function forget() {
  sync.stop();
  localStorage.removeItem(ACCOUNT); // other tabs notice, and stop showing these letters
  localStorage.removeItem(ASKED());
  await wipe().catch(() => {});
}
on("unsent-stay", () => find("unsent").close());
on("unsent-backup", async () => {
  try {
    tell("unsent-problem", await home.backUp());
  } catch {
    tell("unsent-problem", "This browser couldn't read your notes.");
  }
});
on("sign-out", () => leave(false));
on("sign-out-everywhere", () => leave(true));

on("delete-account", () => {
  find("options").close();
  find("leaving-password").value = "";
  tell("leaving-problem", "");
  find("leaving").showModal();
});
on("leaving-cancel", () => find("leaving").close());
on("leaving-backup", async () => {
  try {
    tell("leaving-problem", await home.backUp());
  } catch {
    tell("leaving-problem", "This browser couldn't read your notes. Close this window and try Back up in Your notes.");
  }
});
find("leaving-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  find("leaving-now").disabled = true;
  try {
    await server.deleteAccount(find("leaving-password").value);
    await forget();
    location.replace("/signin?deleted");
  } catch (error) {
    tell("leaving-problem", error.code === "wrong-password" ? "That password is wrong. Nothing was deleted." : problem(error));
    find("leaving-now").disabled = false;
  }
});

/** Another tab signed out, or signed in as someone else: this one must not keep showing these letters. */
addEventListener("storage", ({ key, newValue }) => {
  if (key === ACCOUNT && me && newValue !== me.id) saver.flush().finally(() => location.reload());
});
document.addEventListener("visibilitychange", () => { // perhaps a key was connected in another tab
  if (!document.hidden && me && !me.key) refreshAccount().catch(() => {});
});

function startTalking() {
  if (view === "clean") return;
  if (me.key) session.press();
  else location.assign("/key");
}

// Saving and copying

const copies = find("copies");
const pictures = (name, blobs) =>
  blobs.map((blob, i) => ({ name: `${name}${blobs.length > 1 ? `-${i + 1}` : ""}.png`, blob }));
const KEEP = {
  async copy(letter) {
    await navigator.clipboard.writeText(letterText(letter));
    return "Copied.";
  },
  picture: async (letter) => keep(pictures(fileName(letter), await makePicture(letter, copies))),
  story: async (letter) => keep(pictures(`${fileName(letter)}-story`, await makeStory(letter, copies))),
  text: (letter) => keep([textFile(`${fileName(letter)}.md`, `${letterText(letter, { markdown: true })}\n`)]),
  pdf() {
    print();
    return "";
  },
  clean() {
    setView("clean");
    find("announce").textContent = "Clean view. Press Escape to bring the controls back.";
    return "";
  },
};
async function keep(files) {
  const how = await saveFiles(files);
  if (how === "cancelled") return "";
  if (how === "shared") return "Done.";
  return files.length > 1 ? `Saved ${files.length} pictures to your downloads.` : `Saved ${files[0].name} to your downloads.`;
}

on("keep", () => {
  if (L.isBlank(history.current)) return note("Write something first.");
  find("keeping").returnValue = "";
  find("keeping").showModal();
});
find("keeping").addEventListener("close", async () => {
  const action = KEEP[find("keeping").returnValue];
  if (!action) return;
  page.finish();
  selectBlock(null);
  note("Saving…");
  await new Promise((resolve) => setTimeout(resolve, 30)); // let the window close first
  try {
    note(await action(history.current));
  } catch (error) {
    console.error(error.name); // never the letter
    note("That didn't work. Try again, or pick another way to save.");
  }
});

// Also covers Cmd+P. The tab's name becomes the PDF's name.
addEventListener("beforeprint", () => {
  if (!history || L.isBlank(history.current)) return;
  layOutPrint(history.current, copies);
  document.title = fileName(history.current);
});
addEventListener("afterprint", () => {
  copies.replaceChildren();
  if (history) nameTab();
});

// Leaving clean view. Listening first means the tap does nothing else.
const leaveClean = (event) => {
  if (view !== "clean" || (event.type === "keydown" && event.key !== "Escape")) return;
  event.preventDefault();
  event.stopPropagation();
  setView("letter");
};
document.addEventListener("click", leaveClean, true);
document.addEventListener("keydown", leaveClean, true);

on("undo", undo);
on("redo", redo);

let lampTimer = 0;
const capsule = find("capsule");
capsule.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  if (view === "letter") lampTimer = setTimeout(toggleLamp, LAMP_HOLD);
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

const FIRST_LOOK = 4_000;
async function openDesk() {
  let letter = null;
  try {
    letter = await openLast();
    if (!letter && !(await allLetters()).length) {
      // A new device: give the account's letters a moment to arrive.
      await Promise.race([sync.now(), new Promise((resolve) => setTimeout(resolve, FIRST_LOOK))]);
      const [newest] = (await allLetters()).filter(({ deletedAt }) => !deletedAt).sort((a, b) => b.updatedAt - a.updatedAt);
      const opened = newest && await openLetter(newest.id);
      if (opened?.id) {
        letter = opened;
        rememberOpen(letter.id);
      } else if (!newest) example = createExample();
    }
  } catch {
    say("This browser isn't saving notes. Leave private browsing to keep them.");
  }
  history = createHistory(letter ?? example ?? L.createLetter());
  saved = letter; // opening a letter is not a change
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
  listenForHold(find("talk"), { ...session, press: startTalking });
  listenForTyping(find("keys"), {
    isActive: () => view === "letter",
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
  if (location.hash !== PAGE) setView("home");
  document.body.dataset.ready = "yes";
  dripFrom(find("wordmark"), matchMedia("(max-width: 40rem)").matches ? find("search") : find("rod"));
  sync.now();
  askToMove().catch(() => {});
}

function welcome() {
  find("welcome").hidden = false;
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
  on("only-type", openDesk);
}

async function start() {
  try {
    me = await server.me();
    localStorage.setItem(ACCOUNT, me.id);
  } catch (error) {
    if (error.code === "signed-out") return location.replace("/signin");
    // The letters are on this device, so open them anyway. The key is checked when it is used.
    const id = localStorage.getItem(ACCOUNT);
    if (!id) {
      find("closed").hidden = false;
      find("closed-why").textContent = problem(error);
      return;
    }
    me = { id, key: { last4: "…" } };
    say(problem(error));
  }
  server.useAccount(me.id);
  useAccount(me.id);
  if (localStorage.getItem("syahi.welcomed")) await openDesk();
  else welcome();
}

paintPaper(find("texture"), "cream");
localStorage.removeItem("syahi.device"); // from before there were accounts
// A link from an email lands here if Supabase doesn't know the sign-in page's address.
if (/[#&](access_token|error_code)=/.test(location.hash)) location.replace(`/signin${location.hash}`);
else start();
