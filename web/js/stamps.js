// The three stamps, drawn in code. Slightly worn, and always the same for the same letter.

import { APP_NAME } from "./app-info.js";
import { outline, wobblyLine } from "./core/pencil.js";
import { seeded } from "./core/random.js";
import { svg } from "./dom.js";

export const STAMP_NAMES = { postmark: "Postmark", received: "Received", seal: "Wax seal" };

const line = (d, width, name = "stamp-line") => svg("path", { d, class: name, "stroke-width": width });
const filled = (d, colour, opacity = 1) => svg("path", { d, fill: colour, opacity });

function words(text, x, y, size, turn = 0) {
  const node = svg("text", { x: 0, y: 0, "font-size": size, transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(1)})` });
  node.textContent = text;
  return node;
}

/** Letters round a circle, one by one, so a saved picture can copy them exactly. */
function round(text, radius, size, spread, below = false) {
  return [...text].map((letter, i) => {
    const angle = (i - (text.length - 1) / 2) * spread;
    const turn = (angle * Math.PI) / 180;
    const [x, y] = [Math.sin(turn) * radius, Math.cos(turn) * radius];
    return below ? words(letter, x, y, size, -angle) : words(letter, x, -y, size, angle);
  });
}

/** Small spots where the ink missed the paper. */
function worn(width, height, count, random) {
  let d = "";
  for (let i = 0; i < count; i++) {
    const x = (random() - 0.5) * width;
    const y = (random() - 0.5) * height;
    const size = 0.3 + random() ** 3 * 1.5;
    d += `M${(x - size).toFixed(1)} ${y.toFixed(1)}q${size.toFixed(1)} ${(-size * 1.4).toFixed(1)} ${(size * 2).toFixed(1)} 0q${(-size).toFixed(1)} ${(size * 1.2).toFixed(1)} ${(-size * 2).toFixed(1)} 0Z`;
  }
  return svg("path", { d, class: "stamp-worn" });
}

const ring = (radius, random) => outline({ shape: "ellipse", x: 0, y: 0, w: radius * 2, h: radius * 2 }, random);

function postmark(date, random) {
  const [day, month, year] = date;
  const waves = [-27, -13.5, 0, 13.5, 27].map((y) => {
    let d = `M${56 + Math.abs(y) * -0.25} ${y}`;
    for (let x = 0; x < 4; x++) d += `q8 ${x % 2 ? 7 : -7} 16 0`;
    return line(d, 1.8);
  });
  return svg("g", { transform: "translate(-30 0) rotate(-7)" },
    line(ring(52, random), 2), line(ring(34, random), 1.3),
    ...round(APP_NAME.toUpperCase(), 39, 11, 21), ...round("KHAT", 46.5, 11, 18, true),
    words(`${day} ${month}`, 0, -1, 14), words(year, 0, 15, 14),
    ...waves, worn(170, 106, 110, random));
}

function received(date, random) {
  const box = (w, h, width) => line(outline({ shape: "box", x: 0, y: 0, w, h }, random), width);
  return svg("g", { transform: "rotate(-5)" },
    box(176, 74, 3), box(165, 63, 1.2), words("RECEIVED", 0, 1, 27),
    line(wobblyLine([[-66, 9], [66, 9]], random, 0.5), 1), words(date.join(" "), 0, 25, 13), worn(180, 78, 130, random));
}

function seal(random) {
  const blob = (radius, uneven) => {
    const points = Array.from({ length: 14 }, (_, i) => {
      const angle = (i / 14) * Math.PI * 2;
      const reach = radius + (random() - 0.5) * uneven;
      return [Math.cos(angle) * reach, Math.sin(angle) * reach];
    });
    const between = (a, b) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
    return points.reduce((d, point, i) => `${d}Q${point.map((n) => n.toFixed(1)).join(" ")} ${between(point, points[(i + 1) % 14])}`,
      `M${between(points[13], points[0])}`) + "Z";
  };
  const edge = blob(55, 13);
  const drop = "M0 -25C9 -12 16 -4 16 6A16 16 0 0 1 -16 6C-16 -4 -9 -12 0 -25Z";
  const moved = (node, x, y) => { node.setAttribute("transform", `translate(${x} ${y})`); return node; };
  return svg("g", {},
    moved(filled(edge, "#2a0d08", 0.28), 2.5, 4), filled(edge, "#7d1b16"),
    moved(filled(blob(48, 7), "#a42c22"), -1.5, -2), filled(ring(39, random), "#6d1511"),
    moved(filled(ring(38, random), "#93241c"), 1, 1.6),
    moved(filled(drop, "#5c100d"), -1, -1.4), moved(filled(drop, "#b23a2d"), 0.8, 1.2),
    line("M-37 -29Q-24 -44 -5 -47", 3, "stamp-shine"), line("M-9 5Q-8 12 -1 14", 1.8, "stamp-shine"));
}

const SIZES = { postmark: [200, 124], received: [200, 104], seal: [130, 130] };

export function drawStamp({ kind, date }) {
  const random = seeded(`${kind} ${date}`);
  const parts = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).formatToParts(date);
  const part = (type) => parts.find((each) => each.type === type).value.toUpperCase().slice(0, type === "month" ? 3 : 4);
  const when = [part("day"), part("month"), part("year")];
  const [width, height] = SIZES[kind];
  const drawing = kind === "seal" ? seal(random) : kind === "postmark" ? postmark(when, random) : received(when, random);
  return svg("svg", {
    class: `stamp ${kind}`, viewBox: `${-width / 2} ${-height / 2} ${width} ${height}`, width, height, role: "img",
    "aria-label": kind === "seal" ? "Wax seal" : `${STAMP_NAMES[kind]}, ${when.join(" ")}`,
  }, drawing);
}
