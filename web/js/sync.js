// Keeps this device's letters and the account's the same (PRD 4.9). Nothing here touches the page or
// the browser's storage, so all of it can be tested.
//
// Two rules matter most. A newer letter is never overwritten: if two devices changed it, both are
// kept. And a letter is never swapped while it is being written.

import { readLetter } from "./core/letter-check.js";
import { isBlank } from "./core/letter.js";

const SEND_AFTER = 3_000; // milliseconds after the last change
const TRY_AGAIN = [15_000, 300_000]; // first and longest wait after a failure
const BUSY = 6_000; // look again at a letter that was being written
const AT_ONCE = 4;

const same = (a, b) => JSON.stringify(readLetter(a)) === JSON.stringify(readLetter(b));
const asCopy = (letter, marked) => ({ ...letter, id: crypto.randomUUID(), ...(marked && { copy: true }) });

async function each(list, action) {
  const waiting = [...list];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (waiting.length) await action(waiting.shift());
  }));
}

/**
 * store: see store.js. server: listLetters, getLetter, putLetter, eraseLetter.
 * open: the letter in the machine.
 *   id()                     its ID
 *   flush()                  save what is waiting
 *   replace(letter, before)  show another version, or a clean page for null, if it is still `before` and
 *                            nobody is writing. Returns whether it did
 *   fork(marked)             go on writing under a new ID. Returns the letter
 * onStatus({ code, waiting, asking }), onChange() when letters have come or gone.
 */
export function createSync({ store, server, open, onStatus, onChange, clock = globalThis }) {
  const changed = new Set(); // IDs to send
  const problems = new Map(); // ID -> why the account won't take it
  let wantFull = false;
  let running = null;
  let sending = null; // timers
  let looking = null;
  let asking = 0;
  let wait = TRY_AGAIN[0];
  let closed = false;

  const settle = store.settle;

  /** Do something to a letter that no other tab is writing. Returns false to try again later. */
  async function holding(id, action) {
    const place = await store.borrow(id); // "free", "here" or "elsewhere"
    if (place === "elsewhere") return true; // that tab looks after it
    try {
      if (place === "here") {
        if (open.id() !== id) return false; // on its way into or out of the machine
        await open.flush();
      }
      return (await action(place === "here", await store.look(id))) !== false;
    } finally {
      if (place === "free") store.giveBack(id);
      else if (open.id() !== id) store.release(id); // it went on under another ID
    }
  }

  /** The account has a version this device doesn't. */
  async function receive(id) {
    const { letter: sent, version } = await server.getLetter(id);
    const letter = readLetter(sent);
    if (!letter) return problems.set(id, "unreadable");
    return holding(id, async (here, { record, row }) => {
      if (record?.erased) return; // send() tells the account
      if (record?.unsent) {
        if (same(record.letter, letter)) {
          return settle(id, (now) => ({ row: { version }, record: same(now.record.letter, letter) ? { id, letter, unsent: false } : undefined }));
        }
        if (row?.sending && same(row.sending, letter)) { // our own, but the answer never reached us
          return settle(id, () => ({ row: { version } }));
        }
        const copy = here ? open.fork(true) : asCopy(record.letter, true);
        await settle(id, () => ({ record: { id, letter, unsent: false }, row: { version }, extra: { id: copy.id, letter: copy, unsent: true } }));
        changed.add(copy.id);
        return onChange();
      }
      if (here && !open.replace(letter, record?.letter)) return false;
      await settle(id, (now) => (now.record?.unsent ? undefined : { record: { id, letter, unsent: false }, row: { version } }));
      return onChange();
    });
  }

  /** It was deleted for ever on another device. Changes made here since are kept, as a new letter. */
  const lose = (id) => holding(id, async (here, { record }) => {
    let extra;
    if (record?.unsent && !record.erased && !record.letter.deletedAt && !isBlank(record.letter)) {
      const letter = here ? open.fork(false) : asCopy(record.letter, false);
      extra = { id: letter.id, letter, unsent: true };
      changed.add(letter.id);
    } else if (here && record && !open.replace(null, record.letter)) return false;
    await settle(id, () => ({ record: null, row: null, extra }));
    if (record && !record.erased) onChange();
  });

  async function send(id) {
    const { record, row } = await store.look(id);
    if (!record?.unsent || record.ask) return;
    if (record.erased) {
      await server.eraseLetter(id);
      return settle(id, (now) => (now.record?.erased ? { record: null, row: null } : undefined));
    }
    const { letter } = record;
    const version = row?.version ?? 0;
    // Remember what was sent, in case the tab closes before the answer comes.
    await settle(id, () => ({ row: { version, sending: letter } }));
    const reply = await server.putLetter(id, letter, version);
    problems.delete(id);
    await settle(id, (now) => ({
      row: { version: reply.version },
      record: now.record && !now.record.erased && JSON.stringify(now.record.letter) === JSON.stringify(letter)
        ? { id, letter, unsent: false } : undefined,
    }));
  }

  /** Runs `action`, and deals with answers that are about one letter only. */
  async function attempt(id, action) {
    try {
      if (await action(id) === false) later(BUSY);
    } catch (error) {
      if (["newer", "erased", "not-found"].includes(error.code)) wantFull = true;
      else if (["too-large", "too-many", "bad-request", "unreadable"].includes(error.code)) problems.set(id, error.code);
      else throw error;
    }
  }

  async function compare() {
    const remote = new Map((await server.listLetters()).letters.map((letter) => [letter.id, letter]));
    const { records, rows } = await store.everything();
    for (const [id, { version }] of rows) {
      if (!version || remote.has(id)) continue; // the account has lost it, so send it again
      await settle(id, ({ record }) => ({ row: null, record: !record || record.erased ? null : { ...record, unsent: true } }));
    }
    await each(remote.values(), ({ id, version, erased }) => {
      if (erased) return records.has(id) || rows.has(id) ? attempt(id, lose) : undefined;
      return rows.get(id)?.version === version || records.get(id)?.erased ? undefined : attempt(id, receive);
    });
    for (const [id, { unsent }] of (await store.everything()).records) if (unsent) changed.add(id);
  }

  /** Counting reads every letter, so it isn't done after each pause in typing. */
  async function report(code, count = true) {
    let waiting = changed.size + problems.size;
    if (count) ({ waiting, asking } = await store.count());
    onStatus({ code: code ?? [...problems.values()][0] ?? (waiting ? "waiting" : "saved"), waiting, asking });
    return waiting + asking;
  }

  async function work() {
    const count = wantFull;
    try {
      for (let turns = 0; turns < 4 && (wantFull || changed.size); turns++) {
        if (wantFull) {
          wantFull = false;
          await compare();
        }
        const ids = [...changed];
        changed.clear();
        await each(ids, async (id) => {
          try {
            await attempt(id, send);
          } catch (error) {
            changed.add(id);
            throw error;
          }
        });
      }
      if (wantFull) later(BUSY);
      wait = TRY_AGAIN[0];
      return await report(undefined, count);
    } catch (error) {
      wantFull = true;
      if (!["signed-out", "other-account"].includes(error.code)) {
        later(wait);
        wait = Math.min(wait * 2, TRY_AGAIN[1]);
      }
      return report(error.code ?? "failed", count);
    }
  }

  /** One tab at a time. A second call while running is answered after another round. */
  let next = null;
  function go() {
    if (closed) return Promise.resolve(0);
    if (running) {
      next ??= running.then(() => { next = null; return go(); });
      return next;
    }
    running = store.alone(work).finally(() => { running = null; });
    return running;
  }
  function later(ms) {
    clock.clearTimeout(looking);
    looking = clock.setTimeout(() => { wantFull = true; go(); }, ms);
  }

  return {
    /** Something was saved on this device. */
    changed(ids) {
      for (const id of ids) changed.add(id);
      clock.clearTimeout(sending);
      sending = clock.setTimeout(go, SEND_AFTER);
    },
    /** Send and receive now. Resolves to how many letters are not in the account. */
    now() {
      clock.clearTimeout(looking);
      wantFull = true;
      problems.clear();
      return go();
    },
    /** Send what is waiting, without looking for news. For when the page is hidden. */
    send() {
      if (!changed.size) return Promise.resolve();
      clock.clearTimeout(sending);
      return go();
    },
    report: () => report(),
    stop() {
      closed = true;
      clock.clearTimeout(sending);
      clock.clearTimeout(looking);
    },
  };
}
