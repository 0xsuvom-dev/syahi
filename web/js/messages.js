// Every sentence the status line can show.

const STATES = {
  idle: "",
  starting: "opening the microphone…",
  listening: "listening…",
  reading: "writing…",
  writing: "writing…",
  failed: "",
};

const MESSAGES = {
  "still-writing": () => "still writing…",
  "too-short": () => "Hold a little longer, and talk while you hold.",
  cancelled: () => "Cancelled.",
  silence: () => "Didn't hear anything.",
  "nothing-to-write": () => "Nothing to write.",
  "as-spoken": () => "Typed as spoken.",
  done: ({ seconds }) => `Typed in ${seconds.toFixed(1)} s.`,
  edited: ({ seconds }) => `Changed in ${seconds.toFixed(1)} s. Undo takes it back.`,
  asked: () => "There's a question under the flowchart. Hold and answer it.",
  "no-change": () => "Nothing to change.",
  "bad-edit": () => "That change doesn't fit this flowchart, so nothing was changed.",
  undone: () => "Undone.",
  redone: () => "Redone.",
  "nothing-to-undo": () => "Nothing to undo.",
  "nothing-to-redo": () => "Nothing to redo.",
  "new-page": () => "New page. Your last letter is in Your letters.",
  "already-new": () => "This page is already new.",
  removed: () => "Removed. Undo brings it back.",
  "nothing-to-remove": () => "There's nothing to remove.",
  copied: () => "Copied.",
  "copy-failed": () => "The browser didn't allow copying. Use the Save or copy button.",
  letters: () => "",
  "lamp-on": () => "Lamp on.",
  "lamp-off": () => "Lamp off.",
  "open-first": () => "Open a letter first.",
  "chart-gone": () => "That flowchart is no longer on the page.",

  "mic-blocked": () => "The microphone is blocked. Allow it for this site in your browser's settings, then try again.",
  "mic-missing": () => "No microphone found. Connect one and try again.",
  "mic-failed": () => "The microphone didn't start. Close other apps using it and try again.",

  offline: () => "No internet. Your recording is safe; try again when you're back online.",
  failed: () => "That didn't work. Your recording is safe.",
  busy: ({ wait }) => `Syahi is busy. Try again in ${wait ?? 10} seconds. Your recording is safe.`,
  "device-limit": () => "You've used today's recordings. More tomorrow.",
  "total-limit": () => "Syahi is resting for today. Try again tomorrow.",
  trouble: () => "Syahi is having a problem. Your recording is safe.",
  "too-large": () => "That recording is too long.",
};

export function sentence(state, message) {
  if (!message) return STATES[state];
  return (MESSAGES[message.code] ?? MESSAGES.failed)(message);
}
