// A copy of the letter for saving. It is laid out off screen with the same drawing code and styles as
// the page, then either copied onto a picture, mark by mark, or printed.

import { createView, updateWords } from "./blocks.js";
import { joinLines, paginate } from "./core/paginate.js";
import { element } from "./dom.js";
import { drawStamp } from "./stamps.js";
import { paintSheet } from "./texture.js";

// CSS pixels. `size` is the letter size; `top` and `bottom` are kept clear.
const PICTURE = { width: 800, column: 624, size: 21, top: 72, bottom: 72, scale: 2 };
const STORY = { width: 432, column: 340, size: 17, top: 100, bottom: 116, height: 768, scale: 2.5 }; // 1080 × 1920
const PRINT = { width: 794, column: 624, size: 21, top: 84, bottom: 76, height: 1122, scale: 1 }; // A4
const MOST_PIXELS = 16_000_000; // iPhones refuse larger pictures
const LONGEST_SIDE = 16_000;
const MARGIN = 28; // from the red lines to the text, as on the page

const marginOf = ({ width, column }) => (width - column) / 2 + 14;

/** Build the copy, off screen but laid out, so everything in it can be measured. */
function layOut(letter, format, holder) {
  const sheet = element("div", "sheet");
  const { style } = sheet;
  style.width = `${format.column}px`;
  style.setProperty("--size", `${format.size}px`);
  if (format.height) style.setProperty("--tallest", `${format.height - format.top - format.bottom - 60}px`);
  if (letter.stamp) {
    const stamp = element("div", "sheet-stamp");
    stamp.append(drawStamp(letter.stamp));
    sheet.append(stamp);
  }
  for (const block of letter.blocks) {
    const view = createView(block);
    if (view.ink) {
      updateWords(view);
      view.spoken?.remove();
      view.ink.ariaHidden = null;
    }
    sheet.append(view.node);
  }
  holder.replaceChildren(sheet);
  for (const table of sheet.querySelectorAll(".table")) {
    if (table.scrollWidth > table.clientWidth) table.classList.add("squeeze");
  }
  return sheet;
}

/** What must stay whole: a line, a table row, a flowchart or the stamp. */
function measure(sheet) {
  const { top } = sheet.getBoundingClientRect();
  const place = (box) => ({ top: box.top - top, bottom: box.bottom - top });
  const items = [];
  for (const node of sheet.children) {
    let own;
    if (node.matches(".text, .title")) {
      own = joinLines([...node.querySelectorAll(".word")].flatMap((word) => [...word.getClientRects()].map(place)));
    } else if (node.matches(".table")) {
      own = [...node.querySelectorAll("tr")].map((row) => place(row.getBoundingClientRect()));
      if (own.length > 1) own[0].withNext = true;
    } else {
      own = [place(node.getBoundingClientRect())];
    }
    if (node.matches(".title")) for (const line of own) line.withNext = true;
    items.push(...own);
  }
  return items;
}

const fits = ({ height, top, bottom }) => height - top - bottom;

// Copying onto a picture

/** Draw everything between `from` and `to` in the sheet, with `from` at the top of the space left for it. */
function copyMarks(context, sheet, { left, top, from, to, scale }) {
  const base = sheet.getBoundingClientRect();
  const inside = (box) => box.bottom - base.top > from + 1 && box.top - base.top < to - 1;
  const x0 = left - base.left;
  const y0 = top - from - base.top;
  const styles = new Map();
  const styleOf = (node) => {
    if (!styles.has(node)) {
      const { color, font, fontSize, fontFamily, textTransform, textShadow, textDecorationLine, webkitTextStrokeWidth } = getComputedStyle(node);
      const blur = /([\d.]+)px(?!.*px)/.exec(textShadow);
      styles.set(node, {
        color, font: font || `${fontSize} ${fontFamily}`, upper: textTransform === "uppercase",
        // Browsers write a shadow as "colour x y blur".
        shadow: blur && textShadow.replace(/\s*(-?[\d.]+px\s*){3}/, ""), blur: blur ? Number(blur[1]) : 0,
        struck: textDecorationLine.includes("line-through"), outline: parseFloat(webkitTextStrokeWidth) || 0,
      });
    }
    return styles.get(node);
  };

  // Words
  const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  context.textBaseline = "alphabetic";
  context.lineJoin = "round";
  while (walker.nextNode()) {
    const { currentNode: node } = walker;
    if (node.parentElement.closest("svg") || !node.data.trim()) continue;
    const look = styleOf(node.parentElement);
    context.font = look.font;
    context.fillStyle = context.strokeStyle = look.color;
    context.shadowColor = look.shadow || "transparent";
    context.shadowBlur = look.blur * scale;
    const ascent = Math.round(context.measureText("x").fontBoundingBoxAscent);
    let at = 0;
    for (const letter of node.data) {
      range.setStart(node, at);
      range.setEnd(node, at += letter.length);
      if (!letter.trim()) continue;
      const box = range.getBoundingClientRect();
      if (!inside(box)) continue;
      const [x, y] = [box.left + x0, box.top + y0 + ascent];
      const text = look.upper ? letter.toUpperCase() : letter;
      context.fillText(text, x, y);
      if (look.outline) {
        context.lineWidth = look.outline;
        context.strokeText(text, x, y);
      }
      if (look.struck) context.fillRect(box.left + x0, y - parseFloat(getComputedStyle(node.parentElement).fontSize) * 0.26, box.width, 2);
    }
  }
  context.shadowColor = "transparent";
  context.shadowBlur = 0;

  // Ruled lines in tables
  for (const cell of sheet.querySelectorAll("th, td")) {
    const box = cell.getBoundingClientRect();
    if (!inside(box)) continue;
    context.fillStyle = getComputedStyle(cell, "::after").backgroundColor;
    context.fillRect(box.left + x0, box.bottom + y0 - 1, box.width, 1);
    const { borderLeftWidth, borderLeftColor } = getComputedStyle(cell);
    context.fillStyle = borderLeftColor;
    context.fillRect(box.left + x0, box.top + y0, parseFloat(borderLeftWidth), box.height);
  }

  // Flowcharts and the stamp
  for (const drawing of sheet.querySelectorAll("svg")) {
    if (!inside(drawing.getBoundingClientRect())) continue;
    for (const node of drawing.querySelectorAll("path, text")) {
      const { a, b, c, d, e, f } = node.getScreenCTM();
      const look = getComputedStyle(node);
      context.save();
      context.transform(a, b, c, d, e + x0, f + y0);
      context.globalAlpha = Number(look.opacity);
      context.fillStyle = look.fill;
      context.strokeStyle = look.stroke;
      context.lineWidth = parseFloat(look.strokeWidth);
      context.lineCap = "round";
      if (node.localName === "path") {
        const path = new Path2D(node.getAttribute("d"));
        if (look.fill !== "none") context.fill(path);
        if (look.stroke !== "none") context.stroke(path);
      } else {
        const where = [node.textContent, Number(node.getAttribute("x")), Number(node.getAttribute("y"))];
        context.font = `${look.fontSize} ${look.fontFamily}`;
        context.textAlign = { middle: "center", start: "left" }[look.textAnchor];
        if (look.stroke !== "none") context.strokeText(...where); // paper round a label, so its arrow doesn't cross it
        context.fillText(...where);
      }
      context.restore();
    }
  }
}

function paintPicture(sheet, letter, format, { from, to }, height, number) {
  const { width, top } = format;
  const scale = Math.min(format.scale, Math.sqrt(MOST_PIXELS / (width * height)), LONGEST_SIDE / height);
  const canvas = element("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  context.scale(scale, scale);
  const margin = marginOf(format);
  paintSheet(context, { paper: letter.style.paper, width, height, scale, margin: margin - MARGIN });
  copyMarks(context, sheet, { left: margin, top, from, to, scale });
  if (number) {
    context.font = '14px "Courier Prime"';
    context.textAlign = "center";
    context.fillStyle = "#1e1c1a";
    context.fillText(number, width / 2, height - format.bottom + 44);
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      canvas.width = canvas.height = 0; // give the memory back at once
      if (blob) resolve(blob);
      else reject(new Error("the picture is too large for this browser"));
    }, "image/png");
  });
}

/** The whole letter as one picture. */
export async function makePicture(letter, holder) {
  const sheet = layOut(letter, PICTURE, holder);
  const to = sheet.offsetHeight;
  const blobs = [await paintPicture(sheet, letter, PICTURE, { from: 0, to }, PICTURE.top + to + PICTURE.bottom)];
  holder.replaceChildren();
  return blobs;
}

/** The letter as one or more phone-sized pictures. */
export async function makeStory(letter, holder) {
  await document.fonts.load('14px "Courier Prime"');
  const sheet = layOut(letter, STORY, holder);
  const pages = paginate(measure(sheet), fits(STORY));
  const blobs = [];
  for (const [i, page] of pages.entries()) {
    blobs.push(await paintPicture(sheet, letter, STORY, page, STORY.height, pages.length > 1 && `${i + 1} / ${pages.length}`));
  }
  holder.replaceChildren();
  return blobs;
}

/** Fill `holder` with finished pages for the browser's print window. Real text, so a PDF can be searched. */
export function layOutPrint(letter, holder) {
  const sheet = layOut(letter, PRINT, holder);
  const { top } = sheet.getBoundingClientRect();
  const pages = paginate(measure(sheet), fits(PRINT));
  const parts = [...sheet.querySelectorAll(".word, tr, .diagram, .sheet-stamp")];
  const places = parts.map((part) => part.getBoundingClientRect()).map((box) => (box.top + box.bottom) / 2 - top);
  const { width, height, scale } = PRINT;
  holder.replaceChildren(...pages.map(({ from, to }) => {
    const paper = element("canvas");
    paper.width = width * scale;
    paper.height = height * scale;
    const context = paper.getContext("2d");
    context.scale(scale, scale);
    paintSheet(context, { paper: letter.style.paper, width, height, scale, margin: marginOf(PRINT) - MARGIN });
    parts.forEach((part, i) => part.classList.toggle("elsewhere", places[i] < from || places[i] > to));
    const copy = sheet.cloneNode(true);
    copy.style.left = `${marginOf(PRINT)}px`;
    copy.style.top = `${PRINT.top - from}px`;
    const page = element("div", "print-page");
    page.append(paper, copy);
    return page;
  }));
}
