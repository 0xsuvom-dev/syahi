// Splits a long letter into pages without cutting through a line, a table row or a flowchart.

/**
 * `items` are { top, bottom, withNext } from the top down; withNext keeps a title with what follows.
 * Returns [{ from, to }], each at most `height` tall unless a single item is taller than that.
 */
export function paginate(items, height) {
  const pages = [];
  let start = 0;
  while (start < items.length) {
    let end = start + 1;
    while (end < items.length && items[end].bottom - items[start].top <= height) end++;
    if (end < items.length) {
      let earlier = end;
      while (earlier > start && items[earlier - 1].withNext) earlier--;
      if (earlier > start) end = earlier;
    }
    pages.push({ from: items[start].top, to: Math.max(...items.slice(start, end).map((item) => item.bottom)) });
    start = end;
  }
  return pages;
}

/** Joins overlapping boxes, such as the words of one line, into one item each. */
export function joinLines(boxes) {
  const lines = [];
  for (const { top, bottom } of boxes.toSorted((a, b) => a.top - b.top)) {
    const line = lines.at(-1);
    if (line && line.bottom - top > (bottom - top) / 2) line.bottom = Math.max(line.bottom, bottom);
    else lines.push({ top, bottom });
  }
  return lines;
}
