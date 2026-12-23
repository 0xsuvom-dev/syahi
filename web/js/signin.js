// Signing in and up, forgotten passwords, and the links in our emails, all on one sheet.

import { problem } from "./messages.js";
import { dripFrom } from "./drip.js";
import { createMusic } from "./music.js";
import "./paper.js";
import * as server from "./server.js";

const find = (id) => document.getElementById(id);
const [email, password] = [find("email"), find("password")];
const GAP = 60_000; // Supabase sends one person at most one email a minute

// A link from an email carries a short-lived token after the #. Take it out of the address at once.
const link = new URLSearchParams(location.hash.slice(1));
const linkFor = new URLSearchParams(location.search).get("link");
const justDeleted = new URLSearchParams(location.search).has("deleted");
const isNew = new URLSearchParams(location.search).has("new"); // from "Start writing" on the front page
let token = link.get("access_token");
if (link.has("access_token") || link.has("error_code") || link.has("error") || location.search) {
  history.replaceState(null, "", location.pathname);
}

const SCREENS = {
  in: {
    title: "Sign in", go: "Sign in", fields: ["email", "password"], links: ["new", "forgot"],
    async submit() {
      const { id, connected } = await server.signIn(email.value, password.value);
      localStorage.setItem("syahi.account", id); // so other tabs notice
      location.replace(connected ? "/" : "/key");
    },
  },
  new: {
    title: "Make an account", go: "Make my account", fields: ["email", "password"], newPassword: true, links: ["in"],
    intro: "Next you connect a free Groq key, then you start talking.",
    async submit() {
      await server.signUp(email.value, password.value);
      sentTo("confirm");
    },
  },
  forgot: {
    title: "Forgot your password?", go: "Send me a link", fields: ["email"], links: ["in"],
    intro: "We'll email you a link to choose a new one.",
    async submit() {
      await server.forgotPassword(email.value);
      sentTo("reset");
    },
  },
  again: {
    title: "Get a new link", go: "Send me a link", fields: ["email"], links: ["in", "forgot"],
    intro: "Links work once and last an hour. If yours was used already, your address may be confirmed, so try signing in.",
    async submit() {
      await server.sendAgain(email.value);
      sentTo("confirm");
    },
  },
  sent: { title: "Check your email", go: "Send it again", fields: [], links: ["in"], submit: () => resend() },
  confirmed: { title: "Your address is confirmed", fields: [], links: [], intro: "Sign in to start.", onward: true },
  reset: {
    title: "Choose a new password", go: "Save my password", fields: ["password"], newPassword: true, links: [],
    intro: "This signs you out everywhere else.",
    async submit() {
      try {
        await server.resetPassword(token, password.value);
      } catch (error) {
        if (error.code === "link-expired") {
          token = null;
          show("forgot");
        }
        throw error;
      }
      token = null;
      show("in");
      say("Your new password is saved. Sign in with it.", true);
    },
  },
};
const LINKS = { in: "Sign in instead", new: "Make an account", forgot: "Forgot password?" };

let screen = "in";
function say(text, fine = false) {
  find("problem").textContent = text;
  find("problem").classList.toggle("fine", fine);
}

/** The show that explains Syahi, beside "Make an account" only. The form works before it has arrived. */
function sell(wanted) {
  if (wanted === document.body.classList.contains("selling")) return;
  document.body.classList.toggle("selling", wanted);
  for (const id of ["pitch", "more"]) find(id).hidden = !wanted;
  if (!wanted) scrollTo(0, 0);
  import("./show.js").then(({ startShow, stopShow }) => (document.body.classList.contains("selling") ? startShow() : stopShow()), () => {});
}

function show(name) {
  screen = name;
  sell(name === "new");
  const { title, go, fields, links, intro = "", newPassword = false, onward = false } = SCREENS[name];
  document.title = `${title} - Syahi`;
  find("title").textContent = title;
  find("intro").textContent = intro;
  find("intro").hidden = !intro;
  find("go").textContent = go ?? "";
  find("go").hidden = !go;
  find("go").disabled = false;
  find("onward").hidden = !onward;
  for (const each of ["email", "password"]) {
    find(`${each}-field`).hidden = !fields.includes(each);
    find(each).required = fields.includes(each);
  }
  password.value = "";
  password.autocomplete = newPassword ? "new-password" : "current-password";
  find("password-label").textContent = newPassword && name === "reset" ? "New password" : "Password";
  find("hint").textContent = newPassword ? "At least 10 characters. Any characters will do." : "";
  find("hint").hidden = !newPassword;
  showPassword(false);
  find("links").replaceChildren(...links.flatMap((to) => {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "small-button";
    node.textContent = LINKS[to];
    node.addEventListener("click", () => { show(to); (email.value ? password : email).focus(); });
    return [node];
  }));
  say("");
}

/** The same words whether or not the address has an account, so nobody can find out. */
let resend = null;
function sentTo(kind) {
  const to = email.value;
  const send = kind === "confirm" ? server.sendAgain : server.forgotPassword;
  show("sent");
  find("intro").hidden = false;
  find("intro").textContent = kind === "confirm"
    ? `We sent a link to ${to}. Open it on any device to confirm your address. If you already have an account, no email comes; just sign in.`
    : `If ${to} has an account, a link is on its way. Open it on any device within an hour.`;
  const rest = () => {
    find("go").disabled = true;
    setTimeout(() => { if (screen === "sent") find("go").disabled = false; }, GAP);
  };
  resend = async () => {
    await send(to);
    say("Sent again. Check your spam folder too.", true);
    rest();
  };
  rest();
  find("title").focus();
}

function showPassword(visible) {
  password.type = visible ? "text" : "password";
  find("show").textContent = visible ? "Hide" : "Show";
  find("show").setAttribute("aria-label", visible ? "Hide password" : "Show password");
  find("show").setAttribute("aria-pressed", visible);
}
find("show").addEventListener("click", () => {
  showPassword(password.type === "password");
  password.focus();
});

find("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (find("go").disabled) return;
  say("");
  find("go").disabled = true;
  try {
    await SCREENS[screen].submit();
  } catch (error) {
    if (error.code === "not-confirmed") show("again");
    say(problem(error));
    find("go").disabled = false;
  }
});

// Which screen to open with

if (token && (link.get("type") === "recovery" || linkFor === "reset")) {
  show("reset");
  password.focus();
} else if (token) {
  server.confirmed(token).catch(() => {}); // the address is confirmed already; this ends the link's session
  token = null;
  show("confirmed");
} else if (link.has("error_code") || link.has("error")) {
  show(linkFor === "reset" ? "forgot" : "again");
  say(problem({ code: "link-expired" }));
} else {
  show(isNew ? "new" : "in");
  if (justDeleted) say("Your account is deleted.", true);
  else server.me().then(() => location.replace("/"), () => {}); // already signed in
  email.focus();
}
createMusic(find("music"));
dripFrom(document.querySelector(".wordmark"), document.querySelector("h1"));
document.body.dataset.ready = "yes";
