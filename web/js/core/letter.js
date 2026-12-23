// The letter (PRD section 7). Every function returns a new letter and leaves the old one alone, which
// is what makes undo simple.

export const PAPERS = ["cream", "ivory", "grey"];
export const INKS = ["black", "blue", "brown"];
export const STAMPS = ["postmark", "received", "seal"];
export const FULL_LENGTH = 3000;

const newId = () => crypto.randomUUID();
const newWord = (text) => ({ text, level: null, pauseBefore: "none", struck: [] });
export const splitWords = (text) => text.split(/\s+/).filter(Boolean);
const touch = (letter, blocks) => ({ ...letter, blocks, updatedAt: Date.now() });

export function createLetter(style = {}) {
  const now = Date.now();
  return {
    schemaVersion: 1,
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    style: { paper: "cream", ink: "black", voiceInkOn: true, ...style },
    stamp: null,
    blocks: [],
  };
}

/** Turn the server's pieces into blocks at the end of the letter. Voice ink adds `words` to paragraphs. */
export function addPieces(letter, pieces) {
  const blocks = pieces.map((piece) => {
    if (piece.type === "diagram") return { id: newId(), ...withOwnIds(piece) };
    if (piece.type !== "text") return { id: newId(), ...piece };
    const words = piece.words ?? splitWords(piece.text).map((text) => ({ text }));
    return { id: newId(), type: "text", words: words.map((word) => ({ ...newWord(word.text), ...word })) };
  });
  const before = letter.blocks.filter((block) => !isEmpty(block));
  return touch(letter, [...before, ...blocks]);
}

/** Boxes get IDs made here, n1, n2 and so on, not the ones the model happened to choose. */
function withOwnIds(chart) {
  const ids = new Map(chart.nodes.map(({ id }, i) => [id, `n${i + 1}`]));
  return {
    ...chart,
    nodes: chart.nodes.map((node) => ({ ...node, id: ids.get(node.id) })),
    edges: chart.edges.map((edge) => ({ ...edge, from: ids.get(edge.from), to: ids.get(edge.to) })),
  };
}

const isEmpty = (block) => block.type === "text" && block.words.every((word) => !word.text);

/** Type by hand at the end of the letter. Enter starts a new paragraph. */
export function typeText(letter, text) {
  let blocks = letter.blocks;
  for (const char of text.replace(/\r\n?/g, "\n").replaceAll("\t", " ")) {
    let last = blocks.at(-1);
    if (char === "\n" || last?.type !== "text") {
      last = { id: newId(), type: "text", words: [newWord("")] };
      blocks = [...blocks, last];
      if (char === "\n" || char === " ") continue;
    }
    const words = char === " "
      ? [...last.words, newWord("")]
      : last.words.with(-1, { ...last.words.at(-1), text: last.words.at(-1).text + char });
    blocks = blocks.with(-1, { ...last, words });
  }
  return touch(letter, blocks);
}

/** Backspace on a typewriter: the last letter stays, with a line through it. */
export function strikeLast(letter) {
  const last = letter.blocks.at(-1);
  if (last?.type !== "text") return letter;
  for (let at = last.words.length - 1; at >= 0; at--) {
    const word = last.words[at];
    for (let i = [...word.text].length - 1; i >= 0; i--) {
      if (word.struck.includes(i)) continue;
      const words = last.words.with(at, { ...word, struck: [...word.struck, i] });
      return touch(letter, letter.blocks.with(-1, { ...last, words }));
    }
  }
  return letter;
}

/** Backspace on a computer: the last letter goes. */
export function eraseLast(letter) {
  const last = letter.blocks.at(-1);
  if (last?.type !== "text") return letter;
  const word = last.words.at(-1);
  let words;
  if (word.text) {
    const letters = [...word.text].slice(0, -1); // by letter, so an emoji goes in one press
    const struck = word.struck.filter((i) => i < letters.length);
    words = last.words.with(-1, { ...word, text: letters.join(""), struck });
  } else {
    words = last.words.slice(0, -1);
  }
  if (!words.length || (words.length === 1 && !words[0].text)) {
    return touch(letter, letter.blocks.slice(0, -1));
  }
  return touch(letter, letter.blocks.with(-1, { ...last, words }));
}

export const deleteBlock = (letter, id) =>
  touch(letter, letter.blocks.filter((block) => block.id !== id));

export const replaceBlock = (letter, block) =>
  touch(letter, letter.blocks.map((each) => (each.id === block.id ? block : each)));

export const setStyle = (letter, change) =>
  ({ ...letter, style: { ...letter.style, ...change }, updatedAt: Date.now() });

/** `kind` is one of STAMPS, or null to take the stamp off. */
export const setStamp = (letter, kind, date = Date.now()) =>
  ({ ...letter, stamp: kind && { kind, date }, updatedAt: Date.now() });

export const setDeleted = (letter, deletedAt) => ({ ...letter, deletedAt, updatedAt: Date.now() });

// Reading a letter

const keptLetters = ({ text, struck }) =>
  struck.length ? [...text].filter((_, i) => !struck.includes(i)).join("") : text;

/** One block as plain words, without struck letters. */
export function blockText(block) {
  if (block.type === "text") return block.words.map(keptLetters).filter(Boolean).join(" ");
  if (block.type === "table") return [block.columns, ...block.rows].map((row) => row.join(" ")).join("\n");
  if (block.type === "diagram") return [block.title, ...block.nodes.map((n) => n.label)].filter(Boolean).join(" ");
  return block.text;
}

export const letterLength = (letter) =>
  letter.blocks.reduce((total, block) => total + blockText(block).length, 0);

export const isBlank = (letter) => letter.blocks.every(isEmpty);

/** The first title, or the first few words. */
export function letterName(letter) {
  const title = letter.blocks.find((block) => block.type === "title");
  const source = title ? title.text : letter.blocks.map(blockText).find(Boolean) ?? "";
  const words = source.split(/\s+/);
  const name = words.slice(0, 6).join(" ") + (words.length > 6 ? "…" : "") || "Empty page";
  return letter.copy ? `${name} (copy)` : name;
}

/** What a screen reader says for a block. */
export function describeBlock(block) {
  if (block.type === "title") return `Title: ${block.text}`;
  if (block.type === "table") {
    const rows = block.rows.map((row) => row.map((cell, i) => `${block.columns[i]}: ${cell}`).join(", "));
    return `Table. ${rows.join(". ")}`;
  }
  if (block.type === "diagram") {
    const label = new Map(block.nodes.map((node) => [node.id, node.label]));
    const joined = new Set(block.edges.flatMap(({ from, to }) => [from, to]));
    const lines = block.edges.map(({ from, to, label: by }) =>
      `${label.get(from)} goes to ${label.get(to)}${by ? ` if ${by}` : ""}`);
    const alone = block.nodes.filter((node) => !joined.has(node.id)).map((node) => node.label);
    return `Flowchart${block.title ? ` ${block.title}` : ""}. ${[...lines, ...alone].join(". ")}`;
  }
  return blockText(block) || "Empty paragraph";
}
