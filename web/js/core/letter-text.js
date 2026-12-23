// A letter as plain text, for copying and for a text file.

import { blockText, letterName } from "./letter.js";

const cell = (text) => text.replaceAll("|", "\\|").replace(/\s+/g, " ").trim();
const row = (cells) => `| ${cells.map(cell).join(" | ")} |`;

function chartLines({ nodes, edges }) {
  const label = new Map(nodes.map((node) => [node.id, node.label]));
  const joined = new Set(edges.flatMap(({ from, to }) => [from, to]));
  return [
    ...edges.map(({ from, to, label: by }) => `${label.get(from)} → ${label.get(to)}${by ? ` (${by})` : ""}`),
    ...nodes.filter((node) => !joined.has(node.id)).map((node) => node.label),
  ];
}

/** Tables are Markdown and flowcharts are lines like "Idea → Draft". `markdown` also marks titles and lists. */
export function letterText(letter, { markdown = false } = {}) {
  return letter.blocks.map((block) => {
    if (block.type === "title") return markdown ? `# ${block.text}` : block.text;
    if (block.type === "table") {
      return [row(block.columns), row(block.columns.map(() => "---")), ...block.rows.map(row)].join("\n");
    }
    if (block.type === "diagram") {
      const lines = chartLines(block).map((line) => (markdown ? `- ${line}` : line));
      const title = block.title && (markdown ? `**${block.title}**\n` : block.title);
      return [title, ...lines].filter(Boolean).join("\n");
    }
    return blockText(block);
  }).filter(Boolean).join("\n\n");
}

/** "Exam Week!" becomes "exam-week". */
export function fileName(letter) {
  const words = letterName(letter).toLowerCase().normalize("NFC").replace(/[^\p{L}\p{M}\p{N}]+/gu, "-");
  return [...words].slice(0, 60).join("").replace(/^-+|-+$/g, "") || "letter";
}
