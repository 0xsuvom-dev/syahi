// Typing by hand. A hidden text box receives the keys, so phone keyboards, accents and paste work.

const FILLER = "  "; // phones report Backspace only when there is something to delete

/**
 * onText(text), onBackspace(), onUndo(), onRedo(), onMove(-1 or 1),
 * onScroll(-1 or 1), onDelete(), onLeave().
 * `isActive()` says whether the letter is on the screen.
 * `hasSelection()` says whether a block is selected, which changes what Backspace does.
 */
export function listenForTyping(box, handlers) {
  const reset = () => {
    box.value = FILLER;
    box.setSelectionRange(FILLER.length, FILLER.length);
  };
  let composing = false;

  box.addEventListener("focus", reset);
  box.addEventListener("beforeinput", (event) => {
    if (event.isComposing || event.inputType === "insertCompositionText") return;
    event.preventDefault();
    const { inputType } = event;
    if (inputType.startsWith("delete")) return handlers.onBackspace();
    if (inputType === "insertLineBreak" || inputType === "insertParagraph") return handlers.onText("\n");
    const text = event.data ?? event.dataTransfer?.getData("text/plain");
    if (inputType.startsWith("insert") && text) handlers.onText(text);
  });
  // Accents (Option+E, then E) and phone suggestions arrive when they are finished.
  box.addEventListener("compositionstart", () => { composing = true; });
  box.addEventListener("compositionend", ({ data }) => {
    composing = false;
    if (data) handlers.onText(data);
    reset();
  });

  box.addEventListener("input", () => { if (!composing) reset(); });

  addEventListener("keydown", (event) => {
    if (!handlers.isActive()) return;
    if (composing || event.defaultPrevented || document.querySelector("dialog[open]")) return;
    const { key } = event;
    if ((event.metaKey || event.ctrlKey) && !event.altKey) {
      const letter = key.toLowerCase();
      if (letter !== "z" && letter !== "y") return;
      event.preventDefault();
      if (letter === "y" || event.shiftKey) handlers.onRedo();
      else handlers.onUndo();
      return;
    }
    if (key === "Escape") return handlers.onLeave();
    if (handlers.hasSelection() && (key === "Backspace" || key === "Delete")) {
      event.preventDefault();
      return handlers.onDelete();
    }
    const onButton = event.target.closest?.("button");
    if (!onButton && (key === "ArrowUp" || key === "ArrowDown")) {
      event.preventDefault();
      return handlers.onMove(key === "ArrowUp" ? -1 : 1);
    }
    if (!onButton && (key === "PageUp" || key === "PageDown")) {
      event.preventDefault();
      return handlers.onScroll(key === "PageUp" ? -1 : 1);
    }
    // Start typing from anywhere. Space and Enter still press a button that has the focus.
    const types = key.length === 1 || key === "Backspace" || key === "Dead" || key === "Enter";
    const presses = onButton && (key === " " || key === "Enter");
    if (types && !presses && event.target !== box) box.focus({ preventScroll: true });
  });
}
