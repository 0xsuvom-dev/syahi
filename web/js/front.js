// The front page. The rod stays where it is and the page scrolls as usual; whatever passes the rod is
// typed, spoken or drawn onto the paper, with the same code that draws letters.

import { dripFrom } from "./drip.js";
import { addWord, createView, updateWords } from "./blocks.js";
import { changeChart, drawChart } from "./chart.js";
import { applyOperations } from "./core/chart-edit.js";
import { addPieces, createLetter, splitWords } from "./core/letter.js";
import { seeded } from "./core/random.js";
import { element } from "./dom.js";
import { createScroll } from "./scroll.js";
import { paintDark, paintSheet, paintTiles, PAPER_REPEAT } from "./texture.js";

const ORDER = {
  id: "order",
  type: "diagram",
  title: "",
  nodes: [{ id: "n1", label: "Order aaya", shape: "ellipse" }, { id: "n2", label: "Paid?", shape: "diamond" },
    { id: "n3", label: "Pack karo", shape: "ellipse" }],
  edges: [{ from: "n1", to: "n2", label: "" }, { from: "n2", to: "n3", label: "haan" }],
};
// What the second spoken line asks for, applied by the same rules as a real edit.
const CHANGED = applyOperations(ORDER, [{ op: "add_node", new_id: "new", label: "Reminder bhejo", shape: "box" },
  { op: "connect", node: "n2", to: "new", label: "nahi" }]);
const LOUDNESS = [0.3, 0.15, 0.35, 1, 0.1]; // of the words in the voice ink scene
const TRIP = [
  { type: "title", text: "Goa plan" },
  { type: "text", words: [["Trip", 0.4], ["pakka", 0.6], ["hai.", 0.3], ["Is", 0.3], ["baar", 0.4], ["SACH", 1], ["MEIN.", 1]]
    .map(([text, level]) => ({ text, level, pauseBefore: "none" })) },
  { type: "table", columns: ["Kaun", "Kya"], rows: [["Asha", "Train tickets"], ["Ravi", "Hostel"], ["Main", "Playlist"]] },
];
const STORY = { width: 432, height: 768, column: 340, left: 60, top: 118 }; // as in sheet.js

const find = (id) => document.getElementById(id);
const all = (selector, inside = document) => [...inside.querySelectorAll(selector)];
const root = document.documentElement;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

// Taking the text apart

/** Give `node` letters that can be typed one by one, and keep whole sentences for screen readers. */
function takeApart(node, i) {
  const lines = [...node.childNodes].filter(({ nodeName }) => nodeName === "#text").map((part) => part.data);
  node.replaceChildren(element("span", "spoken", node.textContent.trim()), ...lines.map((line, n) => {
    const ink = element("span", "ink");
    ink.ariaHidden = "true";
    const view = { block: { id: `front ${i} ${n}` }, ink, words: [], spans: [] };
    for (const text of splitWords(line)) addWord(view, { text });
    return ink;
  }));
}

/** A spoken line, each word in a box of its own so it can move. */
function hearWords(node, levels) {
  const parts = [...node.childNodes].flatMap((part) => splitWords(part.textContent).map((text) => ({ text, kind: part.nodeName })));
  const words = parts.map(({ text, kind }, i) => {
    const box = element("span", kind === "S" ? "heard filler" : "heard");
    const ink = element("span", "said-word");
    const level = levels?.[i] ?? null;
    addWord({ block: { id: `heard ${i}` }, ink, words: [], spans: [] }, { text, level });
    box.append(ink);
    return { box, ink, level, filler: kind === "S" };
  });
  const line = element("span", "ink");
  line.ariaHidden = "true";
  words.forEach(({ box, level }, i) => {
    if (i) line.append(level === 1 ? element("span", "gap short", " ") : " ");
    line.append(box);
  });
  const meant = parts.filter(({ kind }) => kind !== "S").map(({ text }) => text).join(" ");
  node.replaceChildren(element("span", "spoken", meant), line);
  return words;
}

function buildWave({ box, level }, i) {
  const random = seeded(`wave ${i}`);
  const wave = element("span", "wave");
  const count = Math.max(3, Math.floor(box.offsetWidth / 7));
  for (let n = 0; n < count; n++) {
    const bar = element("i");
    const swell = Math.sin(((n + 0.7) / (count + 0.4)) * Math.PI);
    bar.style.height = `${Math.round((0.12 + (0.2 + 0.8 * level) * swell * (0.55 + 0.45 * random())) * 100)}%`;
    wave.append(bar);
  }
  box.append(wave);
  return wave;
}

/** The letter for the story picture, on a wide sheet whose two sides will fold behind it. */
function buildStory(holder, typeline) {
  const tall = Math.round(Math.min(480, (typeline - 84) * 0.84));
  const wide = Math.round((tall * STORY.width) / STORY.height);
  const side = Math.floor(Math.min(wide * 0.46, (root.clientWidth - wide) / 2 - 6));
  const scale = Math.min(2, devicePixelRatio || 1);
  const whole = element("canvas");
  whole.width = (wide + side * 2) * scale;
  whole.height = tall * scale;
  const context = whole.getContext("2d");
  context.scale(scale, scale);
  paintSheet(context, { paper: "ivory", width: wide + side * 2, height: tall, scale, margin: side + 20 });
  const piece = (name, from, width) => {
    const node = element("div", name);
    node.style.width = `${width}px`;
    const canvas = element("canvas");
    canvas.width = width * scale;
    canvas.height = whole.height;
    canvas.getContext("2d").drawImage(whole, -from * scale, 0);
    node.append(canvas);
    return node;
  };
  const left = piece("flap left", 0, side);
  const middle = piece("middle", side, wide);
  const right = piece("flap right", side + wide, side);
  for (const flap of [left, right]) flap.append(element("i", "shade"));

  const sheet = element("div", "sheet");
  sheet.style.cssText = `width:${STORY.column}px;left:${STORY.left}px;top:${STORY.top}px;--size:27px`;
  for (const block of addPieces(createLetter(), TRIP).blocks) {
    const view = createView(block);
    if (view.ink) updateWords(view);
    sheet.append(view.node);
  }
  const small = element("div", "small");
  small.style.transform = `scale(${wide / STORY.width})`;
  small.append(sheet);
  const phone = element("div", "phone");
  phone.append(element("i"), element("i"), element("i"));
  middle.append(small, phone);

  const letter = element("div", "letter-sheet");
  letter.style.width = `${wide}px`;
  letter.style.height = `${tall}px`;
  letter.append(left, right, middle);
  const inner = element("div", "inner");
  inner.append(letter);
  const outer = element("div", "outer");
  outer.append(inner);
  outer.role = "img";
  outer.ariaLabel = "A letter with a title, a loud word and a table, folding into a phone-sized picture";
  holder.replaceChildren(outer);
  return { outer, inner, left, right, middle, phone, letter };
}

const drawing = (chart) => {
  const drawn = drawChart(chart);
  find("chart").classList.add("diagram");
  return drawn;
};

// Paper

const tiles = [];
let paintedFor = 0;
function layPaper() {
  const needed = Math.ceil(innerHeight / PAPER_REPEAT) + 1;
  if (paintedFor === root.clientWidth && tiles.length >= needed) return;
  paintedFor = root.clientWidth;
  while (tiles.length < needed) tiles.push(find("tiles").appendChild(element("canvas")));
  paintTiles(tiles, "cream");
  find("tiles").classList.add("dry");
  tilesFrom = null;
}
let tilesFrom = null;
/** The paper scrolls with the page. Sheets that have gone out of view are laid at the other end. */
function movePaper(scroll) {
  const spare = tiles.length * PAPER_REPEAT - innerHeight;
  const first = Math.max(0, Math.round((scroll - spare / 2) / PAPER_REPEAT));
  if (!tiles.length || first === tilesFrom) return;
  tilesFrom = first;
  for (let i = first; i < first + tiles.length; i++) {
    tiles[i % tiles.length].style.transform = `translateY(${i * PAPER_REPEAT}px)`;
  }
}

// Finished and still, for reduced motion

async function showStill() {
  root.classList.add("still");
  await document.fonts.load('20px "Special Elite"');
  const waveWords = hearWords(find("wave"), LOUDNESS);
  for (const { box } of waveWords) box.classList.add("landed");
  find("chart").replaceChildren(drawing(CHANGED).drawing);
  const lay = () => {
    buildStory(find("folding"), 520);
    layPaper();
    movePaper(scrollY);
  };
  lay();
  let width = root.clientWidth;
  addEventListener("resize", () => {
    if (width === root.clientWidth) return;
    width = root.clientWidth;
    lay();
  });
  addEventListener("scroll", () => movePaper(scrollY), { passive: true });
}

// Typed by scrolling

async function showLive() {
  root.classList.add("live");
  const typed = all(".types");
  typed.forEach(takeApart);
  const messy = hearWords(find("messy"));
  const wave = hearWords(find("wave"), LOUDNESS);
  const capsule = find("capsule");
  const dark = find("dark");
  let chart = null; // the flowchart on the page now
  let change = null;
  let running = []; // animations that follow the scroll
  let typeline = 0;
  let kicked = 0;

  const moveCapsule = (x) => {
    const at = `translate3d(${Math.round(x)}px, 0, 0)`;
    capsule.style.transform = at;
    dark.style.transform = at;
  };
  const scroll = createScroll({
    onMark(mark, forwards) {
      moveCapsule(mark.x);
      find("needle").style.transform = `rotate(${-52 + 104 * (mark.level ?? 0)}deg)`;
      const now = performance.now();
      if (!forwards || now - kicked < 70) return;
      kicked = now;
      find("guide").animate([{ transform: "none" }, { transform: "translateY(-7px)", offset: 0.3 }, { transform: "none" }],
        { duration: 90, easing: "ease-out" });
    },
    onFrame: (at) => {
      movePaper(at);
      find("hint").classList.toggle("gone", at > innerHeight * 0.25);
    },
  });

  /** An animation whose clock is the scroll position. */
  const follow = (node, frames, from, to, easing = "linear") => {
    const animation = node.animate(frames, { duration: 1000, fill: "both", easing });
    animation.pause();
    running.push(animation);
    return { from, to, set: (done) => { animation.currentTime = done * 1000; } };
  };

  function swapChart(next) {
    change?.finish();
    const after = drawing(next);
    change = changeChart(chart, after, true);
    chart = after;
  }

  function measure() {
    scroll.clear();
    for (const animation of running) animation.cancel();
    running = [];
    change?.finish();
    change = null;
    const high = innerHeight;
    typeline = find("rod").getBoundingClientRect().top - parseFloat(getComputedStyle(root).getPropertyValue("--guide"));
    const bottomless = scrollY;
    const place = (node) => {
      const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
      return { left, right, top: top + bottomless, bottom: bottom + bottomless, width, height, middle: (top + bottom) / 2 + bottomless };
    };
    const story = buildStory(find("folding"), typeline);
    const holder = find("chart");
    holder.style.minHeight = "";
    holder.replaceChildren(drawing(CHANGED).drawing);
    const after = holder.offsetHeight;
    chart = drawing(ORDER);
    holder.replaceChildren(chart.drawing);
    holder.style.minHeight = `${Math.max(after, holder.offsetHeight)}px`; // so the page keeps its length when the chart changes
    for (const { box } of wave) box.querySelector(".wave")?.remove();
    const waves = wave.map(buildWave);

    const marks = [];
    const moves = [];
    /** When something `x` along its line gets typed, as that line passes the rod. */
    const due = (middle, line, x, column) => middle - typeline + line * (0.8 * progressAlong(x, column) + 0.1);
    const progressAlong = (x, column) => Math.max(0, Math.min(1, (x - column.left) / column.width));

    // Letters
    for (const node of typed) {
      const column = place(node);
      const line = parseFloat(getComputedStyle(node).lineHeight);
      const first = node.closest("#opening");
      for (const letter of all(".word span", node)) {
        const { right } = place(letter);
        const { middle } = place(letter.parentElement); // letters sit a little unevenly, which would mix up their order
        marks.push({
          at: first ? 0 : due(middle, line, right, column),
          x: right,
          show: () => letter.classList.remove("unstruck"),
          hide: () => letter.classList.add("unstruck"),
        });
        letter.classList.add("unstruck");
      }
    }

    // Messy to clean. Measure where each word ends up once the fillers are gone.
    const line = find("messy");
    const column = place(line);
    const tall = parseFloat(getComputedStyle(line).lineHeight);
    const spoken = messy.map(({ box }) => place(box));
    line.classList.add("cleaned");
    const clean = messy.map(({ box, filler }) => (filler ? null : place(box)));
    line.classList.remove("cleaned");
    const cleanFrom = column.middle - typeline + column.height / 2 + tall * 0.4;
    const cleanTo = cleanFrom + high * 0.17;
    const random = seeded("messy");
    messy.forEach(({ box, filler }, i) => {
      const from = due(spoken[i].middle, tall, spoken[i].left, column) - tall * 0.6;
      const at = (scrolled) => Math.max(0, Math.min(1, (scrolled - from) / (cleanTo - from)));
      const lean = (random() - 0.5) * 15;
      const [x, y] = [(random() - 0.5) * 5, (random() - 0.5) * tall * 0.34];
      const settled = `translate(${x}px, ${y}px) rotate(${lean}deg)`;
      const wait = at(cleanFrom + (cleanTo - cleanFrom) * 0.4 * (i / messy.length));
      const end = filler
        ? { opacity: 0, transform: `translate(${x * 5}px, ${tall * (2.4 + random())}px) rotate(${lean * 7}deg)`, offset: Math.min(1, wait + (1 - wait) * 0.75) }
        : { opacity: 1, transform: `translate(${clean[i].left - spoken[i].left}px, ${clean[i].top - spoken[i].top}px) rotate(0deg)`, offset: 1 };
      const frames = [
        { opacity: 0, transform: `translate(${x * 6}px, ${tall * 0.9}px) rotate(${lean * 2.5}deg)`, offset: 0 },
        { opacity: 0.78, transform: settled, offset: at(from + tall * 1.1), easing: "linear" },
        { opacity: 0.78, transform: settled, offset: wait, easing: filler ? "ease-in" : "ease-in-out" }, end];
      if (end.offset < 1) frames.push({ ...end, offset: 1 });
      moves.push(follow(box, frames, from, cleanTo));
      marks.push({ at: from + tall * 0.6, x: spoken[i].right, level: 0.3 + random() * 0.5 });
    });

    // Sound to words
    const heard = place(find("wave"));
    const loudLine = parseFloat(getComputedStyle(find("wave")).lineHeight);
    wave.forEach(({ box, ink, level }, i) => {
      const own = place(box);
      for (const bar of waves[i].children) {
        const { right } = place(bar);
        bar.classList.add("unstruck");
        marks.push({ at: due(own.middle, loudLine, right, heard), x: right, level,
          show: () => bar.classList.remove("unstruck"), hide: () => bar.classList.add("unstruck") });
      }
      const from = own.middle - typeline + loudLine * 1.3 + high * 0.1 * progressAlong(own.left, heard);
      const to = from + high * 0.1;
      moves.push(follow(waves[i], [{ opacity: 1, transform: "scaleY(1)" }, { opacity: 1, transform: "scaleY(.3)", offset: 0.6 }, { opacity: 0, transform: "scaleY(.06)" }], from, to));
      moves.push(follow(ink, [{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1 }], from, to));
    });

    // The flowchart draws itself box by box, and changes when the second line has been said.
    for (const [key, part] of chart.parts) {
      const { bottom, left, width } = place(part.group);
      part.group.classList.add("unstruck");
      marks.push({
        at: bottom - typeline, x: left + width / 2,
        show() {
          const { group } = chart.parts.get(key);
          group.classList.remove("unstruck");
          group.classList.add("sketching");
        },
        hide: () => chart.parts.get(key).group.classList.add("unstruck"),
      });
    }
    const said = place(find("change"));
    marks.push({ at: said.bottom - typeline, x: said.left + said.width / 2, show: () => swapChart(CHANGED), hide: () => swapChart(ORDER) });

    // The lamp
    paintDark(dark, typeline + parseFloat(getComputedStyle(root).getPropertyValue("--guide")));
    const night = all(".types", find("lamp-scene")).map(place);
    const light = (share) => {
      dark.style.opacity = share;
      dark.style.visibility = share ? "visible" : "hidden";
      document.body.toggleAttribute("data-lamp-on", share > 0.5);
    };
    const dusk = night[0].top - typeline;
    const dawn = night.at(-1).bottom - typeline;
    moves.push({ from: dusk - high * 0.08, to: dusk + high * 0.06, set: (done) => { if (scrollY < (dusk + dawn) / 2) light(done); } });
    moves.push({ from: dawn + high * 0.1, to: dawn + high * 0.3, set: (done) => { if (scrollY >= (dusk + dawn) / 2) light(1 - done); } });

    // The story rolls out past the rod, then folds.
    const stage = place(story.outer);
    const out = { from: stage.top - typeline, to: stage.bottom - typeline };
    moves.push(follow(story.outer, [{ transform: "translateY(-100%)" }, { transform: "none" }], out.from, out.to));
    moves.push(follow(story.inner, [{ transform: "translateY(100%)" }, { transform: "none" }], out.from, out.to));
    const fold = { from: out.to - stage.height * 0.12, to: out.to + high * 0.13 };
    const turn = (way) => [{ transform: "perspective(1100px) rotateY(0deg)" }, { transform: `perspective(1100px) rotateY(${way * 178}deg)` }];
    const half = (fold.from + fold.to) / 2;
    moves.push(follow(story.left, turn(-1), fold.from, half, "ease-in-out"), follow(story.right, turn(1), fold.from + high * 0.03, half + high * 0.03, "ease-in-out"));
    for (const flap of [story.left, story.right]) moves.push(follow(flap.querySelector(".shade"), [{ opacity: 0 }, { opacity: 0.5 }], fold.from, half));
    moves.push(follow(story.phone, [{ opacity: 0 }, { opacity: 1 }], half, fold.to));
    moves.push(follow(story.letter, [{ transform: "none" }, { transform: "rotate(-2.5deg) scale(.96)" }], half, fold.to, "ease-out"));

    const furthest = root.scrollHeight - high - 2;
    for (const mark of marks) mark.at = Math.min(mark.at, furthest);
    scroll.use(marks, moves);
  }

  await document.fonts.load('20px "Special Elite"');
  measure();
  root.classList.add("ready");
  // The paper takes longest to paint, so the headline doesn't wait for it.
  setTimeout(() => { layPaper(); movePaper(scrollY); }, 50);

  let [width, rod] = [root.clientWidth, find("rod").offsetTop];
  addEventListener("resize", () => { // phones also resize when their address bar hides
    if (width === root.clientWidth && rod === find("rod").offsetTop) return;
    [width, rod] = [root.clientWidth, find("rod").offsetTop];
    measure();
    layPaper();
    movePaper(scrollY);
  });
}

// A link from an email lands here if Supabase doesn't know the sign-in page's address.
if (/[#&](access_token|error_code)=/.test(location.hash)) location.replace(`/signin${location.hash}`);
else {
  reduced.addEventListener("change", () => location.reload());
  await (reduced.matches ? showStill() : showLive());
  document.body.dataset.ready = "yes";
  dripFrom(document.querySelector(".wordmark"), document.querySelector("h1"));
}
