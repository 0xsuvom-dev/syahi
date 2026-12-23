// Devanagari to rough Latin letters. A copy of romanise_text in bench/wer.py; a test compares them.

const pairs = (keys, values) => new Map([...keys].map((key, i) => [key, values.split(" ")[i]]));
const CONSONANTS = pairs("कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह",
  "k kh g gh n ch chh j jh n t th d dh n t th d dh n p ph b bh m y r l v sh sh s h");
const VOWELS = pairs("अआइईउऊऋएऐओऔऑऍ", "a a i i u u ri e ai o au o e");
const VOWEL_SIGNS = pairs("ािीुूृेैोौॉॅ", "a i i u u ri e ai o au o e");
const NASALS = new Map([["ं", "n"], ["ँ", "n"], ["ः", "h"]]);
const NUKTA = { k: "q", j: "z", ph: "f", d: "r", dh: "rh" };
const VIRAMA = "\u094d";
const NUKTA_SIGN = "\u093c";

function romaniseWord(word) {
  const sounds = []; // [text, kind]: c consonant, a built-in "a", v vowel, n nasal, x other
  const last = () => sounds.at(-1)?.[1];
  for (const char of word.normalize("NFD")) {
    if (CONSONANTS.has(char)) {
      sounds.push([CONSONANTS.get(char), "c"], ["a", "a"]);
    } else if (char === NUKTA_SIGN && sounds.length > 1) {
      const consonant = sounds.at(-2);
      consonant[0] = NUKTA[consonant[0]] ?? consonant[0];
    } else if (char === VIRAMA && last() === "a") {
      sounds.pop();
    } else if (VOWEL_SIGNS.has(char)) {
      if (last() === "a") sounds.pop();
      sounds.push([VOWEL_SIGNS.get(char), "v"]);
    } else if (VOWELS.has(char)) {
      sounds.push([VOWELS.get(char), "v"]);
    } else if (NASALS.has(char)) {
      sounds.push([NASALS.get(char), "n"]);
    } else if (!/\p{M}/u.test(char)) {
      sounds.push([char, "x"]);
    }
  }

  // Hindi drops the built-in "a" at the end of a word, and between vowel-consonant pairs.
  if (sounds.length > 2 && last() === "a") sounds.pop();
  for (let i = sounds.length - 3; i > 1; i--) {
    const kinds = sounds.slice(i - 2, i + 3).map(([, kind]) => kind).join("");
    if (/^[av]cac[av]$/.test(kinds)) sounds.splice(i, 1);
  }
  return sounds.map(([text]) => text).join("");
}

/** Convert only the Devanagari words, leaving everything else as it is. */
export function romaniseText(text) {
  return text
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966))
    .replaceAll("।", ".")
    .replace(/[\u0900-\u0963\u0966-\u097f]+/g, romaniseWord);
}

/** The same, for every string inside a list or object. */
export function romaniseDeep(value) {
  if (typeof value === "string") return romaniseText(value);
  if (Array.isArray(value)) return value.map(romaniseDeep);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, romaniseDeep(item)]));
  }
  return value;
}
