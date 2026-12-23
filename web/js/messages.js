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
  busy: ({ wait }) => `Groq is busy. Try again in ${wait ?? 10} seconds. Your recording is safe.`,
  "used-up": ({ wait }) => `You've used today's free Groq allowance. Try again ${soon(wait)}. You can still type.`,
  "daily-limit": () => "That's the most recordings Syahi allows in a day. More tomorrow. You can still type.",
  "no-key": () => "Connect your Groq key, then come back here and press Retry.",
  "key-refused": () => "Groq no longer accepts your key. Connect a new one, then come back here and press Retry.",
  "key-not-allowed": () => "Your Groq key can't use the models Syahi needs. Connect another, then come back here and press Retry.",
  "signed-out": () => "You're signed out. Sign in, then come back here and press Retry. Your recording is safe.",
  "other-account": () => "Someone else signed in to Syahi in this browser. Reload this page.",
  "accounts-down": () => "Syahi can't reach its accounts right now. Your recording is safe; try again in a minute.",
  trouble: () => "Syahi is having a problem. Your recording is safe.",
  "too-large": () => "That recording is too long.",
};

/** How long until it is worth trying again. `wait` is in seconds. */
function soon(wait) {
  if (!wait) return "later";
  if (wait < 5400) return `in about ${Math.ceil(wait / 60)} minutes`;
  return `in about ${Math.round(wait / 3600)} hours`;
}

export function sentence(state, message) {
  if (!message) return STATES[state];
  return (MESSAGES[message.code] ?? MESSAGES.failed)(message);
}

// What went wrong on the sign-in, key and account screens, and what to do next.
const PROBLEMS = {
  "bad-email": () => "That doesn't look like an email address. Check it and try again.",
  "short-password": () => "Use at least 10 characters. A few words in a row work well.",
  "long-password": () => "That password is too long. Use 72 characters or fewer.",
  "weak-password": () => "That password is too easy to guess. Try a few unrelated words.",
  "same-password": () => "That's your old password. Choose a different one.",
  "wrong-password": () => "The email or password is wrong. Check both, or reset your password.",
  "not-confirmed": () => "Confirm your address first, with the link in the email we sent.",
  "too-many-tries": () => "Too many tries. Wait a few minutes, then try again.",
  "email-not-allowed": () => "Syahi can't send email to that address yet. It is still being tested.",
  "signup-closed": () => "New accounts are closed for now.",
  "link-expired": () => "That link has expired or was already used. Ask for a new one below.",
  "not-a-key": () => "That isn't a Groq key. Groq keys start with gsk_. Copy the whole key and paste it again.",
  "key-refused": () => "Groq refused that key. It may have been deleted, or part of it is missing. Make a new one and paste it.",
  "key-not-allowed": () => "That key can't use the models Syahi needs. Make a key in a project that allows every model, and paste it.",
  busy: ({ wait }) => `Groq is busy. Wait ${wait ?? 10} seconds, then paste the key again.`,
  offline: () => "No internet. Connect, then try again.",
  "signed-out": () => "You're signed out. Reload this page to sign in.",
  "other-account": () => "Someone else signed in to Syahi in this browser. Reload this page.",
  "accounts-down": () => "Syahi can't reach its accounts right now. Try again in a minute.",
  failed: () => "That didn't work. Check your internet and try again.",
};
export const problem = (error) => (PROBLEMS[error.code] ?? PROBLEMS.failed)(error);
