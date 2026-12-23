// Common sense for English: what can be done with the spoken words here, without asking the AI.
// Everything is a guess that must be certain. When in any doubt it returns null, and the AI decides.

const set = (words) => new Set(words.split(/\s+/));

const FILLERS = /(^|[\s,])(?:u+h*m+|u+h+|e+r+m+|h+m+)(?=[\s,.!?]|$)[,.]?/gi;
// Words that are common in English and mean nothing in Hinglish typing.
const ENGLISH = set(`the a an and or but if because that this these those there of for from with about into after before
  i i'm i've i'll i'd my you your you're we we're we'll our they their he she his her him it its it's them
  was were are am be been being have has had will would can could should must might may not don't doesn't didn't
  won't can't isn't wasn't what when where who why how which all some any more most very just than then as at on by
  please want need going get got make made take think know go let's`);
// One of these means Hinglish, which the AI spells better.
const HINDI = set(`hai hain ho hoon hun tha thi ka ki ke ko mein mai maine mera meri mere mujhe hum humne tum tu aap apna apni
  apne yaar bhai nahi nahin nai haan han kya kyu kyun kyunki kyuki kaise kab kahan kaun koi kuch aur ya toh phir fir
  pehle baad matlab woh wo yeh ye kar karo karna karke kiya karunga karenge raha rahi rahe gaya gayi wala wali wale
  jaldi abhi aaj kal sab bahut bohot thoda accha achha theek thik arre banao hatao daal daalo se bas chahiye lagta`);

// Self-corrections, and words that hint at a title, table, list or flowchart.
const NEEDS_THOUGHT = new RegExp(String.raw`\b(?:${[
  "no,? wait", "wait", "actually", "i mean", "sorry", "scratch that", "or rather", "make that", "correction", "let me",
  "you know", "kind of", "sort of", "basically", "tables?", "columns?", "rows?", "flow ?charts?", "charts?", "diagrams?",
  "titles?", "headings?", "headlines?", "lists?", "bullets?", "steps?", "arrows?", "bold", "underline", "new line",
  "new paragraph", "next line", "comma", "full stop", "quote", "colon", "slash", "dash", "no,", "if yes", "if no", "delete", "erase", "undo", "remove the last", "hashtag", "dot com", "at the rate",
].join("|")})(?![\w'])`, "i");
const COUNTING = /(?:^|[.,;!?]\s*)(?:and |then )?(?:first|second|third|last|final)(?:ly)?\b/i; // "First we…", not "the first…"
const LONGEST = 60; // words; longer speech is better split and tidied by the AI

const wordsOf = (text) => text.toLowerCase().replaceAll("’", "'").match(/[\p{L}\p{N}']+/gu) ?? [];
const capital = (text) => text.replace(/\p{L}/u, (letter) => letter.toUpperCase());

/** The text with fillers gone and tidy punctuation, or null if it isn't plain English. */
export function tidyEnglish(transcript) {
  const text = transcript.replace(FILLERS, "$1").replace(/\s+/g, " ").replace(/\s+([,.!?])/g, "$1")
    .replace(/,(?=[,.!?])/g, "").replace(/^[\s,.]+/, "").trim();
  const words = wordsOf(text);
  if (words.length < 3 || words.length > LONGEST || /[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(text)) return null;
  if (words.some((word) => HINDI.has(word)) || NEEDS_THOUGHT.test(text) || COUNTING.test(text)) return null;
  if (words.filter((word) => ENGLISH.has(word)).length < Math.max(2, words.length * 0.25)) return null;
  if (/^(?:okay|ok|so like|well|alright|yeah)\b/i.test(text) || /…|\.\.|--|—/.test(text)) return null;
  if (words.some((word, i) => word === words[i + 1] || (i > 1 && word === words[i - 2] && words[i - 1] === words[i + 1]))) return null; // stammering
  if (words.filter((word) => word === "then").length > 1) return null; // steps, perhaps a flowchart
  // "like" is a filler unless something is liked, or is like something.
  const likes = text.match(/\blike\b/gi)?.length ?? 0;
  const real = text.match(/\b(?:i|you|we|they|would|i'd|don't|really|also|looks?|feels?|sounds?|is|was|just|people) like\b(?!,)/gi)?.length ?? 0;
  if (likes > real) return null;
  const done = text.replace(/(^|[.!?]\s+)(\p{L})/gu, (all, before, letter) => before + letter.toUpperCase());
  return /[.!?]["')]?$/.test(done) ? done : `${done.replace(/[,;:]$/, "")}.`;
}

const COMMANDS = [
  ["undo", /^(?:undo(?: (?:that|it|this|the last (?:change|one)))?|scratch that|take (?:that|it) back)$/],
  ["redo", /^redo(?: (?:that|it|this))?$/],
  ["new-page", /^(?:(?:start|open|make|create|give me) )?a? ?new (?:page|note|letter)$/],
  ["delete-last", /^(?:delete|remove|erase) the last (?:line|paragraph|block|part|table|flow ?chart)$/],
  ["copy", /^copy (?:this|that|it|all|everything|the (?:letter|page|text)|this (?:letter|page))$/],
  ["letters", /^(?:show|open|go to)(?: me)? (?:my|all my|the) (?:letters|notes)$/],
  ["lamp-on", /^(?:turn|switch) on the (?:lamp|light)$|^(?:turn|switch) the (?:lamp|light) on$|^(?:lamp|light) on$/],
  ["lamp-off", /^(?:turn|switch) off the (?:lamp|light)$|^(?:turn|switch) the (?:lamp|light) off$|^(?:lamp|light) off$/],
];
const plain = (text) => wordsOf(text.replace(FILLERS, "$1")).join(" ").replace(/^(?:okay|ok|hey|now|please|can you|could you) /, "")
  .replace(/^please /, "").replace(/ (?:please|now)$/, "");

/** A command, only when it is the whole recording. */
function findCommand(transcript) {
  const said = plain(transcript);
  return COMMANDS.find(([, pattern]) => pattern.test(said))?.[0] ?? null;
}

// Changes to a flowchart

const SHAPES = { diamond: "diamond", decision: "diamond", box: "box", rectangle: "box", square: "box", ellipse: "ellipse", oval: "ellipse", circle: "ellipse" };
const withoutThe = (name) => name.replace(/^(?:the|a|an) /, "").replace(/ (?:box|step|node)$/, "");
const CHANGES = [
  [/^(?:remove|delete) (?!.*\barrow\b)(.+)$/, (find, _, a) => ({ op: "remove_node", node: find(a) })],
  [/^(?:make|turn) (.+?) (?:into )?an? (\w+)$/, (find, _, a, shape) => ({ op: "set_shape", node: find(a), shape: SHAPES[shape] })],
  [/^(?:rename|change) (.+?) to (.+)$/, (find, label, a, b) => ({ op: "rename_node", node: find(a), label: label(b) })],
  [/^add (.+?) after (.+)$/, (find, label, a, b) => ({ op: "insert_after", node: find(b), label: label(a) })],
  [/^add (.+?) between (.+?) and (.+)$/, (find, label, a, b, c) => ({ op: "insert_between", node: find(b), to: find(c), label: label(a) })],
  [/^connect (.+?) (?:to|with) (.+)$/, (find, _, a, b) => ({ op: "connect", node: find(a), to: find(b) })],
  [/^(?:remove|delete) the arrow from (.+?) to (.+)$/, (find, _, a, b) => ({ op: "disconnect", node: find(a), to: find(b) })],
  [/^disconnect (.+?) (?:from|and) (.+)$/, (find, _, a, b) => ({ op: "disconnect", node: find(a), to: find(b) })],
];
const EMPTY = { node: null, to: null, new_id: null, label: null, shape: null };
class Unsure extends Error {}

/** One simple change to boxes that are named exactly, or null. */
function findChange(transcript, chart) {
  const said = plain(transcript);
  const spelling = new Map(transcript.match(/[\p{L}\p{N}'’]+/gu)?.map((word) => [word.toLowerCase().replaceAll("’", "'"), word]));
  const find = (name) => {
    const matches = chart.nodes.filter((node) => [name, withoutThe(name)].some((each) => wordsOf(node.label).join(" ") === each));
    if (matches.length !== 1) throw new Unsure();
    return matches[0].id;
  };
  const label = (name) => {
    const words = withoutThe(name).split(" ");
    // "and", "called" and the like mean there is more to it than a name.
    if (words.length > 5 || words.some((word) => HINDI.has(word) || SHAPES[word]
      || ["and", "then", "that", "called", "named", "something", "it", "which", "after", "before", "between", "box", "to"].includes(word))) throw new Unsure();
    return capital(words.map((word) => spelling.get(word) ?? word).join(" "));
  };
  for (const [pattern, build] of CHANGES) {
    const match = said.match(pattern);
    if (!match) continue;
    try {
      const change = { ...EMPTY, ...build(find, label, ...match.slice(1)) };
      if (change.op === "set_shape" && !change.shape) return null;
      if (change.op.startsWith("insert")) Object.assign(change, { new_id: "new1", shape: "box" });
      return { operations: [change], question: null };
    } catch (error) {
      if (!(error instanceof Unsure)) throw error;
    }
  }
  return null;
}

/**
 * `target` is null for the page, or { chart, previous } for a selected flowchart.
 * Returns { command }, { change } or { pieces }, or null when the AI is needed.
 */
export function understand(transcript, target = null) {
  if (target?.previous) return null; // an answer to a question makes sense only beside it
  const command = findCommand(transcript);
  if (command) return { command };
  if (target) {
    const change = findChange(transcript, target.chart);
    return change && { change };
  }
  // "Type undo that" writes the words themselves.
  const typed = transcript.match(/^\s*(?:type|write)[,:]?\s+(.+)$/i)?.[1];
  if (typed && findCommand(typed)) return { pieces: [{ type: "text", text: capital(typed) }] };
  const text = tidyEnglish(transcript);
  return text && { pieces: [{ type: "text", text }] };
}
