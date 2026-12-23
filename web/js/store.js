// Letters live in this browser only, in IndexedDB.

import { isBlank } from "./core/letter.js";

const LAST_OPEN = "syahi.lastOpen";
const SAVE_AFTER = 300; // milliseconds after the last change

const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

let database = null;
function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("syahi", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("letters", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}

const letters = async (mode) =>
  (await openDatabase()).transaction("letters", mode).objectStore("letters");

/**
 * Only one tab may write a letter, or the older tab would overwrite the newer one's work.
 * The browser frees the claim when the tab closes.
 */
const claimed = new Map();
function claim(id) {
  if (!navigator.locks) return true;
  if (!claimed.has(id)) {
    claimed.set(id, new Promise((resolve) => {
      navigator.locks.request(`syahi.${id}`, { ifAvailable: true }, (lock) => {
        resolve(Boolean(lock));
        return lock ? new Promise(() => {}) : undefined; // held until the tab closes
      });
    }));
  }
  return claimed.get(id);
}

/** The letter that was open last, unless another tab has it. */
export async function openLast() {
  const id = localStorage.getItem(LAST_OPEN);
  if (!id) return null;
  const letter = await done((await letters("readonly")).get(id));
  return letter && !letter.deletedAt && (await claim(id)) ? letter : null;
}

/** Saves shortly after each change, and at once when the page is hidden or closed. */
export function createSaver(onProblem) {
  const waiting = new Map();
  let timer = null;

  async function flush() {
    clearTimeout(timer);
    const batch = [...waiting.values()];
    waiting.clear();
    if (!batch.length) return;
    try {
      const store = await letters("readwrite");
      await Promise.all(batch.map((letter) => {
        claim(letter.id);
        return done(isBlank(letter) ? store.delete(letter.id) : store.put(letter));
      }));
    } catch (error) {
      onProblem(error);
    }
  }

  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => document.hidden && flush());

  return {
    save(letter) {
      waiting.set(letter.id, letter);
      if (!isBlank(letter)) localStorage.setItem(LAST_OPEN, letter.id);
      clearTimeout(timer);
      timer = setTimeout(flush, SAVE_AFTER);
    },
    flush,
  };
}
