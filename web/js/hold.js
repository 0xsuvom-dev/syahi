// Hold to talk: Right Option (Right Alt), or the button by mouse, touch, Space or Enter.

const isTalkKey = (event) => event.code === "AltRight";
const isPressKey = (event) => event.code === "Space" || event.code === "Enter";

export function listenForHold(button, { press, release, cancel }) {
  let keyDown = false;

  addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      keyDown = false;
      if (cancel()) event.preventDefault(); // so the same press doesn't also leave the flowchart
      return;
    }
    if (event.target.matches?.("input")) return; // Right Option types accents in the search line
    if (isTalkKey(event)) {
      event.preventDefault();
      if (keyDown || event.repeat) return;
      keyDown = true;
      press();
    } else if (keyDown && event.code !== "ControlLeft") { // Windows sends Ctrl with Right Alt
      keyDown = false;
      cancel(); // typing a special character, not talking
    }
  });

  addEventListener("keyup", (event) => {
    if (!isTalkKey(event) || !keyDown) return;
    event.preventDefault();
    keyDown = false;
    release();
  });

  // The browser won't report a release that happens while another window is in front.
  addEventListener("blur", () => {
    keyDown = false;
    release();
  });

  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    button.setPointerCapture(event.pointerId);
    press();
  });
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("contextmenu", (event) => event.preventDefault());

  button.addEventListener("keydown", (event) => {
    if (!isPressKey(event)) return;
    event.preventDefault();
    if (!event.repeat) press();
  });
  button.addEventListener("keyup", (event) => {
    if (isPressKey(event)) release();
  });
}
