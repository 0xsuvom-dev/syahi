// Letters live in this browser only, in IndexedDB, with a separate database for each account.

import { isBlank } from "./core/letter.js";

const SAVE_AFTER = 300; // milliseconds after the last change

const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

let account = null;
/** Must be called before anything else here. */
export const useAccount = (id) => { account = id; };
const lastOpen = () => `syahi.lastOpen.${account}`;
export const rememberOpen = (id) => localStorage.setItem(lastOpen(), id);

/**
 * Each record is { id, letter, version, unsent }. The last two are for syncing (PRD 4.9): the version
 * the account last had, 0 for never, and whether this device has changes it hasn't sent.
 */
let database = null;
function openDatabase() {
  database ??= (async () => {
    const opening = indexedDB.open(`syahi-${account}`, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("letters", { keyPath: "id" });
    const db = await done(opening);
    db.onversionchange = () => db.close();
    await adoptOldLetters(db);
    return db;
  })();
  return database;
}

/** Letters written before there were accounts go to the first account that signs in here. */
async function adoptOldLetters(db) {
  const opening = indexedDB.open("syahi");
  opening.onupgradeneeded = () => opening.transaction.abort(); // there are none, so don't make a database
  let old;
  try {
    old = await done(opening);
  } catch {
    return;
  }
  const records = await done(old.transaction("letters").objectStore("letters").getAll());
  const saving = db.transaction("letters", "readwrite");
  for (const record of records) { // the oldest version kept bare letters
    saving.objectStore("letters").put(record.letter ? record : { id: record.id, letter: record, version: 0, unsent: true });
  }
  await new Promise((resolve, reject) => { saving.oncomplete = resolve; saving.onabort = () => reject(saving.error); });
  // Empty it as well as deleting it: a delete can fail, and then the next account would get these too.
  await done(old.transaction("letters", "readwrite").objectStore("letters").clear());
  old.close();
  const last = localStorage.getItem("syahi.lastOpen");
  if (last) rememberOpen(last);
  localStorage.removeItem("syahi.lastOpen");
  indexedDB.deleteDatabase("syahi");
}

/** Remove every trace of this account from this browser. */
export async function wipe() {
  const db = await database?.catch(() => null);
  db?.close();
  localStorage.removeItem(lastOpen());
  await done(indexedDB.deleteDatabase(`syahi-${account}`));
}

const letters = async (mode) =>
  (await openDatabase()).transaction("letters", mode).objectStore("letters");

const versions = new Map(); // of letters already read or saved here
async function put(store, letter) {
  const { id } = letter;
  // Reading first would take a second step, which a closing tab may not live to finish.
  if (!versions.has(id)) versions.set(id, (await done(store.get(id)))?.version ?? 0);
  const version = versions.get(id);
  if (isBlank(letter) && !version) return done(store.delete(id));
  return done(store.put({ id, letter, version, unsent: true }));
}

/**
 * Only one tab may write a letter, or the older tab would overwrite the newer one's work.
 * The browser frees the claim when the tab closes.
 */
const claimed = new Map(); // id -> { held, release }
function claim(id) {
  if (!navigator.locks) return true;
  if (!claimed.has(id)) {
    let release;
    const until = new Promise((resolve) => { release = resolve; });
    const held = new Promise((resolve) => {
      navigator.locks.request(`syahi.${id}`, { ifAvailable: true }, (lock) => {
        resolve(Boolean(lock));
        if (!lock) claimed.delete(id); // so it can be tried again
        return lock ? until : undefined;
      });
    });
    claimed.set(id, { held, release });
  }
  return claimed.get(id).held;
}

/** Let another tab have the letter. */
export function release(id) {
  claimed.get(id)?.release();
  claimed.delete(id);
}

/** Returns the letter, "missing", or "elsewhere" if another tab has it. */
export async function openLetter(id) {
  if (!(await claim(id))) return "elsewhere";
  const record = await done((await letters("readonly")).get(id));
  if (record && !record.letter.deletedAt) {
    versions.set(id, record.version);
    return record.letter;
  }
  release(id);
  return "missing";
}

/** The letter that was open last, unless another tab has it. */
export async function openLast() {
  await openDatabase(); // first, because it may bring in letters from before there were accounts
  const id = localStorage.getItem(lastOpen());
  const letter = id ? await openLetter(id) : null;
  return typeof letter === "string" ? null : letter;
}

/** Every saved letter, including those in the bin. */
export const allLetters = async () =>
  (await done((await letters("readonly")).getAll())).map(({ letter }) => letter);

/** Save letters at once, all or none. */
export async function saveLetters(list) {
  const store = await letters("readwrite");
  await Promise.all(list.map((letter) => put(store, letter)));
}

/** Change a letter that isn't open here. Returns false if another tab has it. */
export async function changeLetter(id, change) {
  if (!(await claim(id))) return false;
  const store = await letters("readwrite");
  const record = await done(store.get(id));
  if (record) await put(store, change(record.letter));
  release(id);
  return true;
}

export async function eraseLetters(ids) {
  const store = await letters("readwrite");
  await Promise.all(ids.map((id) => done(store.delete(id))));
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
        return put(store, letter);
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
      if (!isBlank(letter)) rememberOpen(letter.id);
      clearTimeout(timer);
      timer = setTimeout(flush, SAVE_AFTER);
    },
    flush,
  };
}
