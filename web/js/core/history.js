// Undo and redo. Keeps whole letters, which is cheap because unchanged blocks are shared.

const MOST = 300;
const TYPING_PAUSE = 1000; // letters typed close together are undone together

export function createHistory(first, now = () => Date.now()) {
  let past = [];
  let future = [];
  let current = first;
  let lastTyped = -Infinity;

  return {
    get current() {
      return current;
    },
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
    /** `typing` groups quick keystrokes into one step. */
    change(next, { typing = false } = {}) {
      if (next === current) return;
      const time = now();
      if (!(typing && time - lastTyped < TYPING_PAUSE && past.length)) past = [...past, current].slice(-MOST);
      lastTyped = typing ? time : -Infinity;
      future = [];
      current = next;
    },
    undo() {
      if (!past.length) return false;
      future.push(current);
      current = past.pop();
      lastTyped = -Infinity;
      return true;
    },
    redo() {
      if (!future.length) return false;
      past.push(current);
      current = future.pop();
      lastTyped = -Infinity;
      return true;
    },
  };
}
