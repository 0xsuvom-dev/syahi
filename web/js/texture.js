// The things that are painted once and then only moved: the paper, the machine behind it, and the
// lamp's dark room. Nothing here runs while typing.

import { seeded } from "./core/random.js";

export const PAPER_COLOURS = { cream: [236, 231, 220], ivory: [245, 242, 232], grey: [221, 219, 213] };
export const PAPER_REPEAT = 900; // the paper repeats every this many pixels as it rolls

const sharpness = () => Math.min(2, devicePixelRatio || 1);

function canvasOf(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  return canvas;
}

/** A small picture of random dots, light or dark, for scaling up (stains) or tiling (grain). */
function speckle(width, height, strength, random, wrapRows = 0) {
  const canvas = canvasOf(width, height + wrapRows);
  const context = canvas.getContext("2d");
  const image = context.createImageData(canvas.width, canvas.height);
  for (let i = 0; i < width * height; i++) {
    const value = random() * 2 - 1;
    image.data.set(value > 0 ? [255, 252, 240] : [128, 92, 44], i * 4);
    image.data[i * 4 + 3] = Math.abs(value) * strength;
  }
  // Repeat the first rows at the end, so the enlarged picture joins up with itself.
  image.data.copyWithin(width * height * 4, 0, width * wrapRows * 4);
  context.putImageData(image, 0, 0);
  return canvas;
}

function drawStains(context, width, height, cell, strength, random) {
  const rows = Math.round(height / cell);
  const columns = Math.ceil(width / cell) + 2;
  const small = speckle(columns, rows, strength, random, 2);
  const tall = height / rows;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(small, 0, 0.5, columns, rows, 0, 0, columns * cell, rows * tall);
}

/** One stretch of paper, `across` pixels wide, that can be repeated downwards without a seam. */
function paperStrip(paper, across, scale) {
  const width = across * scale;
  const repeat = PAPER_REPEAT * scale;
  const random = seeded(`paper ${paper}`);
  const strip = canvasOf(width, repeat);
  const context = strip.getContext("2d");
  context.fillStyle = `rgb(${PAPER_COLOURS[paper].join()})`;
  context.fillRect(0, 0, width, repeat);

  drawStains(context, width, repeat, 180 * scale, 20, random);
  drawStains(context, width, repeat, 50 * scale, 11, random);
  drawStains(context, width, repeat, 9 * scale, 8, random);
  context.fillStyle = context.createPattern(speckle(256, 256, 20, random), "repeat");
  context.fillRect(0, 0, width, repeat);

  const area = (across * PAPER_REPEAT) / 1000;
  const place = () => [random() * width, random() * repeat];
  const twice = (y, draw) => [0, y > repeat / 2 ? -repeat : repeat].forEach((shift) => {
    context.save();
    context.translate(0, shift);
    draw();
    context.restore();
  });
  context.lineCap = "round";
  for (let i = 0; i < area * 0.16; i++) { // fibres
    const [x, y] = place();
    const reach = () => (random() - 0.5) * 34 * scale;
    const bend = [x + reach(), y + reach(), x + reach(), y + reach()];
    context.lineWidth = (0.4 + random() * 0.5) * scale;
    context.strokeStyle = random() < 0.55 ? `rgba(110,84,50,${0.08 + random() * 0.14})` : `rgba(255,253,245,${0.25 + random() * 0.3})`;
    twice(y, () => {
      context.beginPath();
      context.moveTo(x, y);
      context.quadraticCurveTo(...bend);
      context.stroke();
    });
  }
  for (let i = 0; i < area * 0.2; i++) { // specks
    const [x, y] = place();
    const size = (0.3 + random() ** 4 * 1.1) * scale;
    context.fillStyle = `rgba(70,50,30,${0.16 + random() * 0.36})`;
    twice(y, () => {
      context.beginPath();
      context.ellipse(x, y, size, size * (0.6 + random() * 0.4), 0, 0, 7);
      context.fill();
    });
  }

  return strip;
}

/** The paper for a saved copy, with its red margin lines. `context` is already scaled by `scale`. */
export function paintSheet(context, { paper, width, height, scale, margin, shift = 0 }) {
  const strip = paperStrip(paper, width, scale);
  for (let y = -(shift % PAPER_REPEAT); y < height; y += PAPER_REPEAT) context.drawImage(strip, 0, y, width, PAPER_REPEAT);
  context.fillStyle = "rgb(176 58 46 / .34)";
  for (const x of [margin, margin + 4]) context.fillRect(x, 0, 1, height);
}

export function paintPaper(canvas, paper) {
  const scale = sharpness();
  const strip = paperStrip(paper, innerWidth, scale);
  canvas.width = strip.width;
  canvas.height = Math.ceil(innerHeight * scale + strip.height);
  const page = canvas.getContext("2d");
  for (let y = 0; y < canvas.height; y += strip.height) page.drawImage(strip, 0, y);
  canvas.style.height = `${canvas.height / scale}px`;
}

/** Paper for a page that scrolls by itself: several copies, each PAPER_REPEAT tall, that join up. */
export function paintTiles(canvases, paper) {
  const strip = paperStrip(paper, document.documentElement.clientWidth, sharpness());
  for (const canvas of canvases) {
    canvas.width = strip.width;
    canvas.height = strip.height;
    canvas.getContext("2d").drawImage(strip, 0, 0);
  }
}

/** The dark machine, ending at the top edge of the paper with its two curled corners. */
export function paintMachine(canvas, paper) {
  const scale = sharpness();
  const width = innerWidth;
  const edge = Math.round(innerHeight * 0.15);
  const curl = Math.min(96, width * 0.16);
  const height = edge + curl;
  canvas.width = width * scale;
  canvas.height = height * scale;
  canvas.style.height = `${height}px`;
  const context = canvas.getContext("2d");
  context.scale(scale, scale);

  const machine = () => {
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(width, 0);
    context.lineTo(width, edge + curl * 0.8);
    context.quadraticCurveTo(width - curl * 0.42, edge + curl * 0.42, width - curl * 1.3, edge);
    context.lineTo(curl * 1.3, edge);
    context.quadraticCurveTo(curl * 0.42, edge + curl * 0.42, 0, edge + curl * 0.8);
    context.closePath();
  };
  machine();
  context.save();
  context.clip();
  const metal = context.createLinearGradient(0, 0, 0, height);
  metal.addColorStop(0, "#1b1815");
  metal.addColorStop(0.3, "#2c2723");
  metal.addColorStop(0.36, "#14110f");
  metal.addColorStop(1, "#231e1a");
  context.fillStyle = metal;
  context.fillRect(0, 0, width, height);
  // The rubber roller the paper goes round.
  const roller = context.createLinearGradient(0, edge * 0.42, 0, edge + curl);
  for (const [at, colour] of [[0, "#0a0908"], [0.18, "#3d3732"], [0.32, "#4b443d"], [0.6, "#25211d"], [1, "#0f0d0b"]]) {
    roller.addColorStop(at, colour);
  }
  context.fillStyle = roller;
  context.fillRect(0, edge * 0.42, width, height);
  const shade = context.createLinearGradient(0, edge - 16, 0, edge);
  shade.addColorStop(0, "rgba(0,0,0,0)");
  shade.addColorStop(1, "rgba(0,0,0,.55)");
  context.fillStyle = shade;
  context.fillRect(0, edge - 16, width, 16);
  context.restore();

  const [r, g, b] = PAPER_COLOURS[paper];
  const tone = (light) => `rgb(${[r, g, b].map((value) => Math.min(255, value * light)).join()})`;
  for (const side of [1, -1]) { // the back of each corner, rolled towards you
    context.save();
    if (side < 0) {
      context.translate(width, 0);
      context.scale(-1, 1);
    }
    context.beginPath();
    context.moveTo(0, edge + curl * 0.8);
    context.quadraticCurveTo(curl * 0.42, edge + curl * 0.42, curl * 1.3, edge);
    context.quadraticCurveTo(curl * 1.08, edge + curl * 0.42, curl * 0.7, edge + curl * 0.62);
    context.quadraticCurveTo(curl * 0.36, edge + curl * 0.8, 0, edge + curl * 0.8);
    context.shadowColor = "rgba(40,28,14,.45)";
    context.shadowBlur = 12 * scale;
    context.shadowOffsetY = 5 * scale;
    const roll = context.createLinearGradient(curl * 0.42, edge + curl * 0.3, curl * 0.72, edge + curl * 0.72);
    for (const [at, light] of [[0, 0.62], [0.35, 0.98], [0.6, 1.06], [1, 0.8]]) roll.addColorStop(at, tone(light));
    context.fillStyle = roll;
    context.fill();
    context.restore();
  }
}

/** Darkness with one soft beam cut out of its middle, rising from the bottom. Stretched by CSS. */
export function paintDark(canvas, rod) {
  const [width, height] = [960, 240];
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const image = context.createImageData(width, height);
  const wide = innerWidth * 3; // what the CSS stretches it to
  const smooth = (value) => {
    const t = Math.max(0, Math.min(1, value));
    return t * t * (3 - 2 * t);
  };
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const x = ((column + 0.5) / width - 0.5) * wide;
      const up = rod + 10 - ((row + 0.5) / height) * innerHeight;
      const spread = 95 + Math.max(0, up) * 0.8;
      const across = smooth(1.25 - Math.abs(x) / spread);
      const along = up < 0 ? smooth(1 + up / 26) : smooth(1.15 - up / (innerHeight * 0.62));
      const light = across * along;
      const at = (row * width + column) * 4;
      image.data.set([12 + 110 * light, 9 + 66 * light, 7 + 8 * light], at); // the light is a little warm
      image.data[at + 3] = 255 * (0.93 - 0.87 * light);
    }
  }
  context.putImageData(image, 0, 0);
}
