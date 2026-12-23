// The list of letters, the bin and backups.

import { letterLength, letterName, setDeleted } from "./core/letter.js";
import { BIN_DAYS, daysLeft, findLetters, groupByMonth, makeBackup, mergeBackup, readBackup } from "./core/library.js";
import { element, svg } from "./dom.js";
import { chooseFile, saveFiles, textFile } from "./files.js";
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

const envelope = () => svg("svg", { viewBox: "0 0 24 24", role: "img", "aria-label": "Stamped" },
  svg("path", { d: "M3.5 6h17v12h-17ZM4 6.5l8 6.5 8-6.5M16.5 14.5H18" }));

export function createHome({ part, search, list, bin, backup, restore, file, hold }, { say, flush, current, onOpen, onReplaced, busy }) {
  let letters = [];
  let showingBin = false;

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
    const title = element("span", "row-name");
    title.append(element("span", "", name), ...(letter.stamp ? [envelope()] : []));
    const length = many(letterLength(letter), "character");
    const about = element("span", "row-about", letter.deletedAt
      ? `${length}, erased in ${many(daysLeft(letter), "day")}` : `${length}, edited ${when.format(letter.updatedAt)}`);
    const item = element("li");
    const open = element(letter.deletedAt ? "div" : "button", "row");
    open.append(title, about);
    item.append(open);
    if (letter.deletedAt) {
      const erase = button("Delete for ever", "small-button", `Delete ${name} for ever`, async () => {
        if (!erase.classList.contains("sure")) { // ask once more, in place
          erase.classList.add("sure");
          erase.textContent = "Really delete?";
          erase.setAttribute("aria-label", `Really delete ${name} for ever?`);
          return;
        }
        await eraseLetters([letter.id]);
        await after("Deleted for ever.");
      });
      item.append(button("Put back", "small-button", `Put back ${name}`, () => move(letter, null, "Back in your letters.")), erase);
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
    part.textContent = showingBin ? "Bin" : "Your letters";
    bin.textContent = inBin.length ? `Bin (${inBin.length})` : "Bin";
    bin.setAttribute("aria-pressed", showingBin);
    if (!found.length) {
      const nothing = from.length ? "No letters match." : showingBin ? "The bin is empty." : `No letters yet. ${hold}`;
      return list.replaceChildren(element("p", "empty", nothing));
    }
    list.replaceChildren(...groupByMonth(found).map(({ month, letters: some }) => {
      const group = element("section");
      const rows = element("ul");
      rows.append(...some.map(row));
      group.append(element("h2", "", month), rows);
      return group;
    }));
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
    if (moved === false) return say("That letter is open in another tab.");
    if (moved) await after(message);
  }

  /** Runs something that reads or writes letters, and says so if the browser refuses. */
  async function attempt(action) {
    try {
      return await action();
    } catch (error) {
      console.error(error.name); // never the letter
      say("This browser couldn't read or save your letters. Try again.");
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
    if (!letters.length) return "There are no letters to back up yet.";
    const day = new Date().toLocaleDateString("en-CA"); // 2026-12-23
    await saveFiles([textFile(`syahi-backup-${day}.json`, makeBackup(letters), "application/json")]);
    return `Saved a backup of ${many(letters.length, "letter")}. Keep the file somewhere safe.`;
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
    const damaged = read.damaged ? ` ${many(read.damaged, "letter")} in the file couldn't be read.` : "";
    say(changed.length ? `Restored ${many(changed.length, "letter")}.${damaged}` : `Everything in that backup is already here.${damaged}`);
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
      list.closest("section").scrollTop = 0;
      return attempt(load);
    },
  };
}
