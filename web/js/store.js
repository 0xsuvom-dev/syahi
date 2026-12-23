// The copy of the letters on this device, in IndexedDB, with a separate database for each account.
// The page only ever reads and writes this copy. sync.js keeps it the same as the account.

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
 * "letters" holds { id, letter, unsent }. Other forms: { id, erased, unsent } was deleted for ever here
 * and the account doesn't know yet; `ask` marks a letter from before syncing, which waits for a yes.
 * "sync" holds { id, version, sending }: the version the account last had, and a letter that was sent
 * but whose arrival was never confirmed. Only sync.js changes it, so saving a letter needs no reading first.
 */
let database = null;
let ready = null; // the open database itself, for a tab that is closing and can't wait
function openDatabase() {
  database ??= (async () => {
    const opening = indexedDB.open(`syahi-${account}`, 2);
    opening.onupgradeneeded = ({ oldVersion }) => {
      opening.result.createObjectStore("sync", { keyPath: "id" });
      if (!oldVersion) return opening.result.createObjectStore("letters", { keyPath: "id" });
      const cursor = opening.transaction.objectStore("letters").openCursor();
      cursor.onsuccess = () => {
        const at = cursor.result;
        if (!at) return;
        at.update({ id: at.value.id, letter: at.value.letter, unsent: true, ask: true });
        at.continue();
      };
    };
    const db = await done(opening);
    db.onversionchange = () => db.close();
    await adoptOldLetters(db);
    ready = db;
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
    saving.objectStore("letters").put({ id: record.id, letter: record.letter ?? record, unsent: true, ask: true });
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

const finished = (transaction) => new Promise((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onabort = () => reject(transaction.error);
});

/** Remove every trace of this account from this browser. */
export async function wipe() {
  const db = await openDatabase().catch(() => null);
  localStorage.removeItem(lastOpen());
  if (db) { // empty it first, because a delete can fail
    const clearing = db.transaction(["letters", "sync"], "readwrite");
    for (const name of ["letters", "sync"]) clearing.objectStore(name).clear();
    await finished(clearing);
    db.close();
  }
  await done(indexedDB.deleteDatabase(`syahi-${account}`));
}

async function stores(mode) {
  const transaction = (await openDatabase()).transaction(["letters", "sync"], mode);
  return { transaction, letters: transaction.objectStore("letters"), sync: transaction.objectStore("sync") };
}

let onWrite = () => {};
/** `action` is given the IDs of letters changed here. */
export const whenChanged = (action) => { onWrite = action; };

/** Saves in one step, which even a closing tab lives to finish. */
async function put({ letters, sync }, letter) {
  const { id } = letter;
  if (isBlank(letter) && !(await done(sync.get(id)))) return done(letters.delete(id));
  return done(letters.put({ id, letter, unsent: true }));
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

/** Letters that sync.js holds for a moment. Anyone else in this tab waits. */
const borrowed = new Map(); // id -> { until, end }
async function claimInTurn(id) {
  while (borrowed.has(id)) await borrowed.get(id).until;
  return claim(id); // with nothing in between, so nobody can borrow it first
}

/** Returns the letter, "missing", or "elsewhere" if another tab has it. */
export async function openLetter(id) {
  if (!(await claimInTurn(id))) return "elsewhere";
  const record = await done((await stores("readonly")).letters.get(id));
  if (record?.letter && !record.letter.deletedAt) return record.letter;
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
  (await done((await stores("readonly")).letters.getAll())).filter(({ erased }) => !erased).map(({ letter }) => letter);

/** Save letters at once, all or none. */
export async function saveLetters(list) {
  const at = await stores("readwrite");
  await Promise.all(list.map((letter) => put(at, letter)));
  onWrite(list.map(({ id }) => id));
}

/** Change a letter that isn't open here. Returns false if another tab has it. */
export async function changeLetter(id, change) {
  if (!(await claimInTurn(id))) return false;
  const at = await stores("readwrite");
  const record = await done(at.letters.get(id));
  if (record?.letter) await put(at, change(record.letter));
  release(id);
  onWrite([id]);
  return true;
}

/** Delete for ever. If the account may have the letter, remember to tell it. */
export async function eraseLetters(ids) {
  const { letters, sync } = await stores("readwrite");
  await Promise.all(ids.map(async (id) =>
    done(await done(sync.get(id)) ? letters.put({ id, erased: true, unsent: true }) : letters.delete(id))));
  onWrite(ids);
}

/** What sync.js needs. */
export const forSync = {
  /** Run while no other tab does the same. */
  alone: (action) => (navigator.locks ? navigator.locks.request(`syahi.sync.${account}`, action) : action()),
  /** Hold a letter so that nobody writes it: "free" if nobody had it, "here" if it is open in this tab, or "elsewhere". */
  async borrow(id) {
    if (claimed.has(id)) return (await claim(id)) ? "here" : "elsewhere";
    let end;
    borrowed.set(id, { until: new Promise((resolve) => { end = resolve; }), end });
    if (await claim(id)) return "free";
    this.giveBack(id);
    return "elsewhere";
  },
  release,
  giveBack(id) {
    release(id);
    const { end } = borrowed.get(id);
    borrowed.delete(id);
    end();
  },
  async look(id) {
    const { letters, sync } = await stores("readonly");
    const [record, row] = await Promise.all([done(letters.get(id)), done(sync.get(id))]);
    return { record, row };
  },
  async everything() {
    const { letters, sync } = await stores("readonly");
    const [records, rows] = await Promise.all([done(letters.getAll()), done(sync.getAll())]);
    const byId = (list) => new Map(list.map((each) => [each.id, each]));
    return { records: byId(records), rows: byId(rows) };
  },
  /**
   * Read a letter and change it in one step. `change({ record, row })` returns what to store: `record`,
   * `row`, and `extra` for one more letter. null deletes, undefined leaves it alone.
   */
  async settle(id, change) {
    const { transaction, letters, sync } = await stores("readwrite");
    const all = finished(transaction);
    const [record, row] = await Promise.all([done(letters.get(id)), done(sync.get(id))]);
    const next = change({ record, row }) ?? {};
    for (const [store, value] of [[letters, next.record], [sync, next.row && { id, ...next.row }]]) {
      if (value) store.put(value);
      else if (value === null) store.delete(id);
    }
    if (next.extra) letters.put(next.extra);
    await all;
  },
  /** Letters that are only on this device. */
  async count() {
    const list = [...(await this.everything()).records.values()].filter(({ unsent }) => unsent);
    const asking = list.filter(({ ask }) => ask).length;
    return { waiting: list.length - asking, asking };
  },
};

/** The answer to "Save these letters to your account?" was yes. */
export async function allowSync() {
  const { transaction, letters } = await stores("readwrite");
  const all = finished(transaction);
  const list = (await done(letters.getAll())).filter(({ ask }) => ask);
  for (const { id, letter } of list) letters.put({ id, letter, unsent: true });
  await all;
  onWrite(list.map(({ id }) => id));
}

/** Saves shortly after each change, and at once when the page is hidden or closed. */
export function createSaver(onProblem) {
  const waiting = new Map();
  let timer = null;

  async function write(batch) {
    try {
      const at = await stores("readwrite");
      await Promise.all(batch.map((letter) => {
        claim(letter.id);
        return put(at, letter);
      }));
      onWrite(batch.map(({ id }) => id));
    } catch (error) {
      onProblem(error);
    }
  }

  /** Resolves when everything given so far is stored. */
  let writing = Promise.resolve();
  function flush() {
    clearTimeout(timer);
    const batch = [...waiting.values()];
    waiting.clear();
    if (batch.length) writing = Promise.all([writing, write(batch)]);
    return writing;
  }

  /** The tab may be closing: start and finish the save without waiting for anything. */
  function flushAtOnce() {
    const batch = [...waiting.values()].filter((letter) => !isBlank(letter));
    try {
      if (batch.length && ready) {
        const saving = ready.transaction("letters", "readwrite");
        for (const letter of batch) saving.objectStore("letters").put({ id: letter.id, letter, unsent: true });
        saving.commit();
      }
    } catch { /* the ordinary save below reports it */ }
    flush();
  }
  addEventListener("pagehide", flushAtOnce);
  document.addEventListener("visibilitychange", () => document.hidden && flushAtOnce());

  return {
    save(letter) {
      waiting.set(letter.id, letter);
      if (!isBlank(letter)) rememberOpen(letter.id);
      clearTimeout(timer);
      timer = setTimeout(flush, SAVE_AFTER);
    },
    flush,
    get idle() {
      return !waiting.size;
    },
    /** The letter goes on under another ID, so nothing more may be written under this one. */
    forget: (id) => waiting.delete(id),
  };
}
