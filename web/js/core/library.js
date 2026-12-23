// All the letters together: finding, grouping, the bin and backups. No browser needed.

import { readLetter } from "./letter-check.js";
import { blockText, letterName } from "./letter.js";

const DAY = 86_400_000;
export const BIN_DAYS = 30;

const plain = (text) => text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");

/** Letters containing every word typed in the search line, newest first. */
export function findLetters(letters, search) {
  const wanted = plain(search).split(/\s+/).filter(Boolean);
  return letters.filter((letter) => {
    if (!wanted.length) return true;
    const text = plain([letterName(letter), ...letter.blocks.map(blockText)].join(" "));
    return wanted.every((word) => text.includes(word));
  }).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** [{ month: "December 2026", letters }], keeping the order given. */
export function groupByMonth(letters) {
  const name = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });
  const groups = new Map();
  for (const letter of letters) {
    const month = name.format(letter.updatedAt);
    groups.set(month, [...(groups.get(month) ?? []), letter]);
  }
  return [...groups].map(([month, list]) => ({ month, letters: list }));
}

/** Whole days until a binned letter is erased. 0 means now. */
export const daysLeft = ({ deletedAt }, now = Date.now()) =>
  Math.max(0, Math.ceil((deletedAt + BIN_DAYS * DAY - now) / DAY));

export const makeBackup = (letters, now = Date.now()) =>
  JSON.stringify({ app: "syahi", backup: 1, savedAt: new Date(now).toISOString(), letters });

/** Returns { letters, damaged }, or null if the file is not a backup. */
export function readBackup(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  if (file?.app !== "syahi" || file.backup !== 1 || !Array.isArray(file.letters)) return null;
  const letters = file.letters.map(readLetter).filter(Boolean);
  return { letters, damaged: file.letters.length - letters.length };
}

/**
 * What to save when a backup is restored. The newer version of a letter wins, and a letter that is
 * in the bin here but not in the backup comes back.
 */
export function mergeBackup(mine, theirs) {
  const own = new Map(mine.map((letter) => [letter.id, letter]));
  const changed = new Map();
  for (const letter of theirs) {
    const here = changed.get(letter.id) ?? own.get(letter.id);
    const best = !here || letter.updatedAt > here.updatedAt ? letter : here;
    const comesBack = best.deletedAt && !letter.deletedAt;
    const next = comesBack ? { ...best, deletedAt: null } : best;
    if (next !== here) changed.set(letter.id, next);
  }
  return [...changed.values()];
}
