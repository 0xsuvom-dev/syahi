// Two real browsers signed in to the same account. Needs no key and no Supabase. Run with: npm run check:sync
// SCREENSHOTS=folder saves pictures along the way.

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { finish, openChrome, openPage, presser, signInQuietly, startWithAccounts, step, until, wait, whenStuck } from "./chrome.js";
import { addUser, GOOD_KEY, groqModels } from "./pretend.js";

const PORT = 8796;
const SITE = `http://localhost:${PORT}`;
const MARK = "Zebrakhana";

async function check() {
  const { world, server } = await startWithAccounts(PORT, groqModels);
  const user = addUser(world, "asha@example.com");

  async function browser(profile) {
    const page = await openPage(openChrome(profile));
    await signInQuietly(page, SITE, user, GOOD_KEY);
    await page.read("localStorage.setItem('syahi.welcomed', 'yes')");
    const press = presser(page);
    const at = {
      page,
      ready: () => until("the page", () => page.read("document.body?.dataset.ready === 'yes'"), 12_000),
      async open() { await page.send("Page.navigate", { url: `${SITE}/#write` }); await wait(200); await at.ready(); },
      click: (id) => page.read(`document.getElementById("${id}").click()`),
      text: (id) => page.read(`document.getElementById("${id}").textContent`),
      letter: () => page.read("[...document.querySelectorAll('#letter .ink')].map((n) => n.textContent).join('|')"),
      type: async (words) => { for (const each of words) await press(each); },
      press,
      offline: (value) => page.send("Network.emulateNetworkConditions", { offline: value, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
      /** As when the reader comes back to the tab. */
      look: () => page.read("document.dispatchEvent(new Event('visibilitychange'))"),
      rows: () => page.read("[...document.querySelectorAll('#letters .row-name')].map((n) => n.textContent)"),
      /** Twice in a row, because a slow page may still be showing what was true before the last change. */
      saved() {
        let times = 0;
        return until("everything to be saved", async () => {
          await at.look();
          await wait(500);
          times = (await at.text("kept-words")) === "Saved to your account." ? times + 1 : 0;
          return times === 2;
        }, 12_000);
      },
      async picture(name) {
        if (!process.env.SCREENSHOTS) return;
        await wait(300);
        writeFileSync(join(process.env.SCREENSHOTS, `${name}.png`), Buffer.from((await page.send("Page.captureScreenshot")).data, "base64"));
      },
    };
    return at;
  }
  const [laptop, phone] = await Promise.all([browser("laptop"), browser("phone")]);
  whenStuck(async () => {
    const about = (at) => at.page.read("[document.body.dataset.sync, document.getElementById('status')?.textContent, document.getElementById('kept-words')?.textContent, document.querySelector('#letter')?.innerText].join(' ~ ')");
    return `Laptop: ${await about(laptop)}\nPhone: ${await about(phone)}\nProblems: ${JSON.stringify([laptop.page.problems, phone.page.problems])}\n`
      + `Rows: ${JSON.stringify(world.letters.map(({ id, version, erased }) => [id, version, erased]))}\nServer: ${server.output.slice(-1200)}`;
  });
  const live = () => world.letters.filter(({ erased }) => !erased);

  await laptop.open();
  assert.match(await laptop.letter(), /^Bas bolo/);
  await laptop.type(MARK);
  await until("it to be sent after the pause", () => live().length === 1, 6_000);
  await laptop.saved(); // a slow browser sends the first letters before the rest are typed
  await phone.open(); // a new device: the letter is there, not the example
  assert.equal(await phone.letter(), MARK);
  step("a letter written in one browser opens in another, signed in to the same account");

  const first = live()[0].version;
  await laptop.type(" one");
  await until("the change", () => live()[0].version > first, 6_000);
  await laptop.saved();
  await phone.look();
  await until("it to arrive", async () => (await phone.letter()) === `${MARK} one`, 10_000); // a note changed in the last 5 seconds waits for 6 more
  assert.equal(await phone.text("status"), "Updated from another device.");
  await phone.picture("updated");

  // Both write while the phone has no internet
  await phone.offline(true);
  await phone.type(" phone");
  await laptop.type(" laptop");
  const { version } = live()[0];
  await until("the laptop's", () => live()[0].version > version, 6_000);
  await phone.click("open-home");
  await until("the message", async () => /waiting (for internet|to be saved)/.test(await phone.text("kept-words")), 8_000);
  await phone.picture("waiting");
  await phone.page.read("history.back()");
  await until("the letter", () => phone.page.read("document.body.dataset.view === 'letter'"));
  await phone.type("!");
  await phone.offline(false);
  await phone.look();
  await until("the explanation", async () => (await phone.text("status")).startsWith("This note also changed on another device"));
  assert.equal(await phone.letter(), `${MARK} one phone!`, "the words being written stay in the machine");
  await phone.type("!");
  await phone.saved();
  await phone.click("open-home");
  await until("both", async () => (await phone.rows()).length === 2);
  assert.deepEqual((await phone.rows()).sort(), [`${MARK} one laptop`, `${MARK} one phone!! (copy)`]);
  await phone.picture("both-kept");
  await laptop.saved();
  await laptop.click("open-home");
  await until("both on the laptop", async () => (await laptop.rows()).length === 2);
  step("a letter changed in two places is kept twice, and says so");

  // Closed right after typing, long before the 3 seconds
  await phone.click("home-new");
  await phone.type("Closed early");
  await phone.page.send("Page.navigate", { url: "about:blank" });
  await wait(200);
  await phone.open();
  assert.equal(await phone.letter(), "Closed early");
  await phone.saved();
  await laptop.look();
  await until("it on the laptop", async () => (await laptop.rows()).includes("Closed early"));
  assert.equal(live().length, 3);
  step("a tab closed right after typing loses nothing");

  // Deleted for ever on one, while it is open on the other
  await laptop.page.read(`[...document.querySelectorAll('#letters li')].find((li) => li.textContent.includes("Closed early")).querySelector(".small-button").click()`);
  await until("the bin", async () => (await laptop.text("bin")) === "Bin (1)");
  await laptop.click("bin");
  for (const words of ["Delete for ever", "Really delete?"]) {
    await until(words, () => laptop.page.read(`[...document.querySelectorAll('#letters button')].some((b) => b.textContent === "${words}")`));
    await laptop.page.read(`[...document.querySelectorAll('#letters button')].find((b) => b.textContent === "${words}").click()`);
  }
  await until("it to leave the account", () => live().length === 2);
  await wait(4_000); // until the phone has been still for 5 seconds
  await phone.look();
  await until("a clean page", async () => (await phone.letter()) === "", 10_000);
  step("a letter deleted for ever on one device leaves the other");

  // Signing out
  await phone.type("Not sent yet");
  world.lettersDown = true;
  await phone.click("settings");
  await phone.click("sign-out");
  await until("the warning", () => phone.page.read("document.getElementById('unsent').open"), 8_000);
  assert.match(await phone.text("unsent-count"), /^1 note not in your account yet$/);
  await phone.picture("unsent");
  await phone.click("unsent-stay");
  assert.equal(await phone.letter(), "Not sent yet");
  world.lettersDown = false;
  await phone.click("settings");
  await phone.click("sign-out");
  await until("signed out", () => phone.page.read("location.pathname === '/signin'"), 8_000);
  assert.deepEqual(await phone.page.read("indexedDB.databases()"), [], "this device's copies are gone");
  assert.ok(!(await phone.page.read("JSON.stringify(localStorage)")).includes(user.id));
  assert.equal(live().length, 3, "what was waiting was sent first");
  await signInQuietly(phone.page, SITE, user);
  await phone.open();
  assert.equal(await phone.letter(), "Not sent yet");
  await phone.type(" and lost");
  world.lettersDown = true;
  await phone.click("settings");
  await phone.click("sign-out");
  await until("the warning", () => phone.page.read("document.getElementById('unsent').open"), 8_000);
  await phone.click("unsent-anyway");
  await until("signed out", () => phone.page.read("location.pathname === '/signin'"), 8_000);
  world.lettersDown = false;
  step("signing out sends what is waiting, warns if it can't, and removes this device's copies");

  assert.ok(!JSON.stringify(world.letters).includes(MARK) && !server.output.includes(MARK));
  assert.ok(world.letters.every((row) => row.erased || (row.encrypted_letter.length > 50 && row.iv)));
  step("the database and the server's output hold no readable word");
  assert.deepEqual([laptop.page.problems, phone.page.problems], [[], []]);
}

await finish(check, "Letters stay the same in both browsers.");
