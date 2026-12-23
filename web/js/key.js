// The guide to connecting a Groq key. The key is in the box until Connect is pressed, and nowhere else.

import { dripFrom } from "./drip.js";
import { goToStep, tick } from "./guide.js";
import { problem } from "./messages.js";
import "./paper.js";
import * as server from "./server.js";

const find = (id) => document.getElementById(id);
const box = find("key");
if (!CSS.supports("-webkit-text-security", "disc")) box.type = "password";

function say(text, fine = false) {
  find("problem").textContent = text;
  find("problem").classList.toggle("fine", fine);
}

/** Pasting a whole key shows that the steps before it are done. */
function lookAtBox() {
  say("");
  if (/^\s*gsk_\w{20,}\s*$/.test(box.value)) tick(1, 2, 3, 4);
}
box.addEventListener("input", lookAtBox);

let away = false;
find("open-groq").addEventListener("click", () => {
  away = true;
  goToStep(3, false); // what to do there, ready for when they look back
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !away) return;
  away = false;
  tick(1, 2);
  box.focus();
});

find("paste").addEventListener("click", async () => {
  try {
    box.value = (await navigator.clipboard.readText()).trim();
    lookAtBox();
    find("connect").focus();
  } catch {
    say("Your browser didn't allow that. Click in the box and paste with the keyboard, or hold the box on a phone.");
    box.focus();
  }
});

function showConnected(last4) {
  document.body.classList.add("connected");
  find("capsule-label").textContent = "Connected";
  find("later").textContent = "Start writing";
  tick(1, 2, 3, 4, 5);
  find("later").className = "main-button";
  find("connect").className = "main-button quiet";
  find("connect").textContent = "Replace";
  say(`Connected. Your key ends in ${last4}.`, true);
}

find("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const key = box.value;
  box.value = "";
  if (!key.trim()) {
    say("Paste your key first.");
    return box.focus();
  }
  say("Checking with Groq…", true);
  find("connect").disabled = true;
  try {
    const { last4 } = await server.connectKey(key);
    showConnected(last4);
    goToStep(5); // to see the light come on
    find("later").focus({ preventScroll: true });
  } catch (error) {
    if (error.code === "signed-out") return location.replace("/signin");
    say(problem(error));
    box.focus();
  } finally {
    find("connect").disabled = false;
  }
});

try {
  const me = await server.me();
  localStorage.setItem("syahi.account", me.id);
  server.useAccount(me.id);
  if (me.key) showConnected(me.key.last4);
} catch (error) {
  if (error.code === "signed-out") location.replace("/signin");
  else say(problem(error));
}
dripFrom(document.querySelector(".wordmark"), document.querySelector("h1"));
document.body.dataset.ready = "yes";
