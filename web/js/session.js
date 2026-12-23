// The rules for one recording at a time (PRD section 4.1). Nothing here touches the page, so the
// recorder, server and clock can be replaced in tests.

import { encodeWav, hasSpeech } from "./wav.js";

export const SHORTEST_HOLD = 300; // milliseconds
export const LONGEST_HOLD = 5 * 60 * 1000;

/**
 * States: idle, starting (microphone opening), listening, reading (speech to text), writing,
 * failed (the recording is kept for Retry).
 *
 * onState(state, message) is called on every change, onPieces(pieces, { words, samples }) when text is
 * ready, with the spoken words' times and the sound, for voice ink.
 * chooseTarget() is called when recording starts. It returns null for the page, or for a flowchart
 * { chart, previous }, where previous is the { command, question } this recording answers. The words
 * go there whatever is selected later: onEdit(target, edit, transcript) returns a message code.
 *
 * understand(transcript, target) may settle it without the AI; see core/common-sense.js. It returns
 * { command }, { change }, { pieces } or null. onCommand(command) returns a message code.
 *
 * A message is a code that messages.js turns into a sentence.
 */
export function createSession({ recorder, server, onState, onPieces, onEdit, chooseTarget = () => null,
  understand = () => null, onCommand, clock = globalThis }) {
  let state = "idle";
  let job = 0; // goes up whenever older work should be ignored
  let heardAt = 0;
  let timer = null;
  let samples = null;
  let target = null;
  let heard = null; // the speech reply, kept so that Retry doesn't use up a second recording
  let request = null;

  function become(next, message = null) {
    state = next;
    onState(next, message);
  }

  function finish(message) {
    job++;
    clock.clearTimeout(timer);
    request?.abort();
    request = samples = target = heard = null;
    become("idle", message);
  }

  async function press() {
    if (state === "reading" || state === "writing") return onState(state, { code: "still-writing" });
    if (state !== "idle") return;
    const mine = ++job;
    target = chooseTarget();
    become("starting");
    try {
      await recorder.start();
    } catch (error) {
      if (mine === job) finish({ code: error.code ?? "mic-failed" });
      return;
    }
    if (mine !== job) return;
    heardAt = clock.performance.now();
    timer = clock.setTimeout(release, LONGEST_HOLD);
    become("listening");
  }

  async function release() {
    if (state === "starting") return stopRecording({ code: "too-short" });
    if (state !== "listening") return;
    if (clock.performance.now() - heardAt < SHORTEST_HOLD) return stopRecording({ code: "too-short" });
    clock.clearTimeout(timer);
    const mine = ++job;
    become("reading");
    let recorded;
    try {
      recorded = await recorder.stop();
    } catch {
      if (mine === job) finish({ code: "mic-failed" });
      return;
    }
    if (mine !== job) return;
    if (!hasSpeech(recorded)) return finish({ code: "silence" });
    samples = recorded;
    await send();
  }

  function stopRecording(message) {
    recorder.cancel();
    finish(message);
  }

  async function send() {
    const mine = ++job;
    const started = clock.performance.now();
    request = new AbortController();
    const { signal } = request;
    become("reading");
    const fail = (error) => {
      if (mine === job) become("failed", { code: error.code ?? "failed", wait: error.wait });
    };
    if (!heard) {
      let reply;
      try {
        reply = await server.transcribe(encodeWav(samples), signal);
      } catch (error) {
        return fail(error);
      }
      if (mine !== job) return;
      heard = reply;
    }
    const { text: transcript, words } = heard;
    if (!transcript) return finish({ code: "silence" });
    const seconds = () => (clock.performance.now() - started) / 1000;

    const known = understand(transcript, target);
    if (known?.command) {
      const { command } = known;
      finish(); // first, because a command may open another letter
      const code = await onCommand(command);
      if (state === "idle") onState(state, { code });
      return;
    }
    become("writing");
    if (target) {
      let change;
      try {
        change = known?.change ?? await server.edit(target.chart, transcript, target.previous, signal);
      } catch (error) {
        return fail(error);
      }
      if (mine === job) finish({ code: onEdit(target, change, transcript), seconds: seconds() });
      return;
    }

    let result;
    try {
      result = known ?? await server.write(transcript, signal);
    } catch {
      result = { pieces: [{ type: "text", text: transcript }], asSpoken: true };
    }
    if (mine !== job) return;
    if (!result.pieces.length) return finish({ code: "nothing-to-write" });
    onPieces(result.pieces, { words, samples });
    finish({
      code: result.asSpoken ? "as-spoken" : "done",
      seconds: seconds(),
    });
  }

  return {
    press,
    release,
    /** Esc, Discard, or another key pressed while holding. Returns whether there was anything to cancel. */
    cancel() {
      if (state === "idle") return false;
      if (state === "starting" || state === "listening") stopRecording({ code: "cancelled" });
      else finish({ code: "cancelled" });
      return true;
    },
    retry() {
      return state === "failed" ? send() : undefined;
    },
    get state() {
      return state;
    },
  };
}
