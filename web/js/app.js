import { APP_NAME } from "./app-info.js";
import { renderPiece } from "./blocks.js";
import { listenForHold } from "./hold.js";
import { sentence } from "./messages.js";
import { askForMicrophone, createRecorder } from "./recorder.js";
import * as server from "./server.js";
import { createSession } from "./session.js";

const find = (id) => document.getElementById(id);
const [welcome, desk, letter, status, talk, retry, discard] =
  ["welcome", "desk", "letter", "status", "talk", "retry", "discard"].map(find);

for (const node of document.querySelectorAll("[data-app-name]")) node.textContent = APP_NAME;

const session = createSession({
  recorder: createRecorder(),
  server,
  onState(state, message) {
    status.textContent = sentence(state, message);
    document.body.dataset.state = state;
    retry.hidden = discard.hidden = state !== "failed";
    talk.hidden = state === "failed";
  },
  onPieces(pieces) {
    letter.append(...pieces.map(renderPiece));
    letter.lastElementChild.scrollIntoView({ block: "nearest" });
  },
});

retry.addEventListener("click", session.retry);
discard.addEventListener("click", session.cancel);

function openDesk() {
  welcome.hidden = true;
  desk.hidden = false;
  listenForHold(talk, session);
  talk.focus();
}

if (localStorage.getItem("syahi.welcomed")) {
  openDesk();
} else {
  welcome.hidden = false;
  find("allow").addEventListener("click", async () => {
    find("welcome-status").textContent = "";
    try {
      await askForMicrophone();
      localStorage.setItem("syahi.welcomed", "yes");
      openDesk();
    } catch (error) {
      find("welcome-status").textContent = sentence("idle", error);
    }
  });
}
