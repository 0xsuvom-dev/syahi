// The home page: the notes as pages to pick up, the bin and backups.

import { drawChart } from "./chart.js";
import { blockText, letterLength, letterName, setDeleted } from "./core/letter.js";
import { BIN_DAYS, daysLeft, findLetters, groupByMonth, makeBackup, mergeBackup, readBackup } from "./core/library.js";
import { element, svg } from "./dom.js";
import { chooseFile, saveFiles, textFile } from "./files.js";
import { drawStamp } from "./stamps.js";
import { allLetters, changeLetter, eraseLetters, saveLetters } from "./store.js";

const MOST_BYTES = 100_000_000;
const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const many = (count, thing) => `${count.toLocaleString("en")} ${thing}${count === 1 ? "" : "s"}`;

function button(text, className, label, action) {
  const node = element("button", className, text);
  node.type = "button";
  node.setAttribute("aria-label", label);
  node.addEventListener("click", action);
  return node;
}

const PEEK = 420; // letters shown on a page's small picture

function peekBlock(block) {
  if (block.type === "diagram") {
    const node = element("div", "diagram");
    node.append(drawChart(block).drawing);
    return node;
  }
  if (block.type === "table") {
    const node = element("table");
    const row = (cells, kind) => { const line = element("tr"); line.append(...cells.map((cell) => element(kind, "", cell))); return line; };
    node.append(row(block.columns, "th"), ...block.rows.slice(0, 6).map((cells) => row(cells, "td")));
    return node;
  }
  return element("p", block.type === "title" ? "peek-title" : "", blockText(block).slice(0, PEEK));
}

/** A small picture of the top of a page. Screen readers get the name and length instead. */
function drawPeek({ blocks, stamp, style }) {
  const page = element("span", "peek");
  page.ariaHidden = "true";
  Object.assign(page.dataset, { paper: style.paper, ink: style.ink });
  const words = element("div", "peek-words");
  let room = PEEK;
  for (const block of blocks) {
    if (room <= 0) break;
    words.append(peekBlock(block));
    room -= block.type === "diagram" ? PEEK / 2 : blockText(block).length + 40;
  }
  page.append(element("i", "tack"), words, ...(stamp ? [drawStamp(stamp)] : []));
  return page;
}

export function createHome({ part, search, list, bin, backup, restore, file, hold }, { say, flush, current, onOpen, onReplaced, busy, onListed, example }) {
  let letters = [];
  let showingBin = false;
  const peeks = new Map(); // drawn once for each version of a note

  function peek(letter) {
    const drawn = peeks.get(letter.id);
    if (drawn?.at === letter.updatedAt) return drawn.page;
    const page = drawPeek(letter);
    peeks.set(letter.id, { at: letter.updatedAt, page });
    return page;
  }

  async function load() {
    await flush();
    letters = await allLetters();
    const over = letters.filter((letter) => letter.deletedAt && !daysLeft(letter));
    if (over.length) {
      await eraseLetters(over.map(({ id }) => id));
      letters = letters.filter((letter) => !over.includes(letter));
    }
    show();
  }

  function row(letter) {
    const name = letterName(letter);
    const length = many(letterLength(letter), "character");
    const about = element("span", "row-about", letter.deletedAt
      ? `${length}, erased in ${many(daysLeft(letter), "day")}` : `${length}, edited ${when.format(letter.updatedAt)}`);
    const item = element("li");
    const open = element(letter.deletedAt ? "div" : "button", "row");
    open.append(element("span", "row-name", name), about, peek(letter));
    item.append(open);
    if (letter.deletedAt) {
      const erase = button("Delete for ever", "small-button kept", `Delete ${name} for ever`, async () => {
        if (!erase.classList.contains("sure")) { // ask once more, in place
          erase.classList.add("sure");
          erase.textContent = "Really delete?";
          erase.setAttribute("aria-label", `Really delete ${name} for ever?`);
          return;
        }
        await eraseLetters([letter.id]);
        await after("Deleted for ever.");
      });
      item.append(button("Put back", "small-button kept", `Put back ${name}`, () => move(letter, null, "Back in your notes.")), erase);
    } else {
      open.type = "button";
      open.addEventListener("click", () => attempt(() => onOpen(letter.id)));
      item.append(button("Delete", "small-button", `Delete ${name}`,
        () => move(letter, Date.now(), `In the bin for ${BIN_DAYS} days.`)));
    }
    return item;
  }

  function show() {
    const inBin = letters.filter((letter) => letter.deletedAt);
    const from = showingBin ? inBin : letters.filter((letter) => !letter.deletedAt);
    const found = findLetters(from, search.value);
    part.textContent = showingBin ? "Bin" : "Your notes";
    bin.textContent = inBin.length ? `Bin (${inBin.length})` : "Bin";
    bin.setAttribute("aria-pressed", showingBin);
    if (!found.length) {
      const nothing = from.length ? "No notes match." : showingBin ? "The bin is empty." : `No notes yet. ${hold}`;
      list.replaceChildren(element("p", "empty", nothing));
      const sample = !letters.length && example();
      if (sample) list.append(sampleRow(sample));
      return onListed();
    }
    list.replaceChildren(...groupByMonth(found).map(({ month, letters: some }) => {
      const group = element("section");
      const rows = element("ul");
      rows.append(...some.map(row));
      group.append(element("h2", "", month), rows);
      return group;
    }));
    onListed();
  }

  /** What a new account can open before it has written anything. */
  function sampleRow(letter) {
    const open = element("button", "row");
    open.type = "button";
    open.append(element("span", "row-name", "An example"), element("span", "row-about", "What Syahi can do"), drawPeek(letter));
    open.addEventListener("click", () => attempt(() => onOpen(letter.id)));
    const [rows, item] = [element("ul"), element("li")];
    item.append(open);
    rows.append(item);
    return rows;
  }

  async function after(message) {
    await load();
    say(message);
    search.focus({ preventScroll: true }); // the button that had the focus is gone
  }

  async function move(letter, deletedAt, message) {
    if (letter.id === current().id) {
      if (busy()) return;
      onReplaced(null); // a clean page takes its place in the machine
      await flush();
    }
    const moved = await attempt(() => changeLetter(letter.id, (latest) => setDeleted(latest, deletedAt)));
    if (moved === false) return say("That note is open in another tab.");
    if (moved) await after(message);
  }

  /** Runs something that reads or writes letters, and says so if the browser refuses. */
  async function attempt(action) {
    try {
      return await action();
    } catch (error) {
      console.error(error.name); // never the letter
      say("This browser couldn't read or save your notes. Try again.");
    }
  }

  search.addEventListener("input", show);
  bin.addEventListener("click", () => {
    showingBin = !showingBin;
    search.value = "";
    say("");
    show();
  });

  /** Returns what to tell the reader. */
  async function backUp() {
    await load();
    if (!letters.length) return "There are no notes to back up yet.";
    const day = new Date().toLocaleDateString("en-CA"); // 2026-12-23
    await saveFiles([textFile(`syahi-backup-${day}.json`, makeBackup(letters), "application/json")]);
    return `Saved a backup of ${many(letters.length, "note")}. Keep the file somewhere safe.`;
  }
  backup.addEventListener("click", () => attempt(async () => say(await backUp())));

  restore.addEventListener("click", () => attempt(async () => {
    if (busy()) return;
    const chosen = await chooseFile(file);
    if (!chosen) return;
    const read = chosen.size < MOST_BYTES ? readBackup(await chosen.text()) : null;
    if (!read) return say("That file isn't a Syahi backup.");
    await flush();
    const changed = mergeBackup(await allLetters(), read.letters);
    await saveLetters(changed);
    const open = changed.find(({ id }) => id === current().id);
    if (open) onReplaced(open.deletedAt ? null : open);
    showingBin = false;
    search.value = "";
    await load();
    const damaged = read.damaged ? ` ${many(read.damaged, "note")} in the file couldn't be read.` : "";
    say(changed.length ? `Restored ${many(changed.length, "note")}.${damaged}` : `Everything in that backup is already here.${damaged}`);
  }));

  document.addEventListener("visibilitychange", () => { // another tab may have changed something
    if (!document.hidden && !list.closest("[hidden]")) attempt(load);
  });

  return {
    backUp,
    refresh: () => attempt(load),
    open() {
      showingBin = false;
      search.value = "";
      return attempt(load);
    },
  };
}
