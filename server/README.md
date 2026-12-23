# Syahi website and server

The site is in `web/`. This folder holds the small server that hosts it. The server looks after
accounts (with Supabase), keeps each user's Groq key encrypted, and talks to Groq with it. For now it
runs on your Mac, or online with Cloudflare (step 4).

## 1. Install (once)

```sh
cd ~/Desktop/syahi/server
npm install
```

## 2. Set up Supabase (once)

1. Go to <https://supabase.com/dashboard>, sign in, and press **New project**. Name it `syahi`, let it make a database password, save that in your password manager, pick the region nearest you, and create it. Wait until it is ready.
2. Open **SQL Editor**, start a new query, paste everything from `server/supabase/setup.sql`, and press **Run**. It should say "Success".
3. Open **Authentication > Sign In / Providers > Email**. Check that Email is on and **Confirm email** is on. Set the minimum password length to **10**. Save.
4. Open **Authentication > URL Configuration**. Set **Site URL** to `http://localhost:8787`. Under **Redirect URLs**, add `http://localhost:8787/**`. Save.
5. Open **Authentication > Rate Limits** and turn on **Enable IP address forwarding**.
6. Open **Settings > API Keys**. Find the **secret key**, which starts with `sb_secret_`. If there is none, create one. Never put it in a file, a chat or a message.
7. In Terminal, run the line below. It asks for the project's URL (`https://` + project ID + `.supabase.co`) and the secret key, then makes two secrets, one that encrypts Groq keys and one that encrypts letters. All of it goes into your Mac's Keychain, not into a file.

   ```sh
   npm run setup
   ```

8. Check it. Every line should say `ok`.

   ```sh
   npm run check:supabase
   ```

9. Save both secrets in your password manager. Each line puts one on the clipboard without showing it, so paste after each. If the first is lost, everyone has to connect their Groq key again. **If the second is lost, every letter in every account is unreadable for ever.**

   ```sh
   security find-generic-password -s syahi-key-secret -w | pbcopy
   security find-generic-password -s syahi-letter-secret -w | pbcopy
   ```

Supabase's built-in emails go only to people on your Supabase team, so sign up with the email you use
for Supabase. It sends 2 an hour. To invite others you need an email service and a domain (milestone 11).
A free project pauses after a week without use; press **Restore** in the dashboard.

## 3. Start

```sh
npm start
```

Open <http://localhost:8787> in your browser. Press `Ctrl+C` in Terminal to stop.

## 4. Put it online

1. Make a free account at <https://dash.cloudflare.com/sign-up> and confirm the email.
2. Run `npx wrangler login` and press **Allow** in the browser.
3. Run `npm run deploy`. The first time, it asks for a `workers.dev` name, which becomes part of the address. It takes the secrets from your Keychain, and prints the address at the end.
4. In Supabase, open **Authentication > URL Configuration**. Set **Site URL** to that address, and add the address with `/**` after it under **Redirect URLs**. Keep the localhost one, for testing.
5. Run `npm run check:online -- https://the-address`.

Run `npm run deploy` again after every change. The online site and your Mac use the same Supabase project, so they share accounts and notes.

## Checks (no accounts or keys needed)

```sh
npm test                 # the rules, accounts, keys, limits and failures
npm run check:browser    # recording and typing in Chrome, with a pretend microphone, Groq and Supabase (Mac only)
npm run check:letters    # letters, stamps, saving and backups in Chrome
npm run check:sync       # two browsers signed in to one account
npm run check:front      # the front page: scrolling both ways, phone and laptop, reduced motion, no JavaScript, speed
npm run check:home       # home, the key guide, the tune and the dripping name: phone and laptop, reduced motion, speed
npm run check:accounts   # a first visit from sign-up to typed words, two accounts, and a search for leaked keys
```

## Where things are

| File | Purpose |
|---|---|
| `src/api.js` | Every address the page can ask for, and the three AI jobs: `transcribe`, `write` and `edit` |
| `src/front.js` | Decides what `/` shows: home for people who are signed in, the front page for everyone else. Sends http:// to https:// |
| `src/accounts.js` | Signing up, in and out, new passwords, connecting a key, deleting an account |
| `src/session.js` | The sign-in cookies, and who is asking |
| `src/keys.js` | Saves each user's Groq key, encrypted |
| `src/letters.js` | Saves letters, compressed and encrypted, and refuses to overwrite a newer one |
| `src/seal.js` | The encryption both of them use |
| `src/supabase.js` | Talks to Supabase. The only file that uses its secret key |
| `src/groq.js` | Talks to Groq with the user's key |
| `src/contracts.js` | Prompts and schemas, kept the same as `bench/contracts.py` |
| `src/usage.js` | Counts today's recordings. Set the limit in `wrangler.jsonc` |
| `supabase/setup.sql` | The tables of encrypted keys and letters, which only the server can read |
| `test/pretend.js` | A pretend Supabase and Groq for the checks |
| `../web/index.html`, `../web/front.css`, `../web/js/front.js` | The front page: its words, its look, and its scenes |
| `../web/js/scroll.js` | Turns scrolling into typing |
| `../web/write.html`, `../web/js/app.js` | Home and the writing page |
| `../web/home.css`, `../web/js/home.js`, `../web/js/desk.js` | Home: its look, its notes, and what moves |
| `../web/js/signin.js`, `../web/js/key.js` | The sign-in page and the key guide |
| `../web/guide.css`, `../web/js/guide.js` | The key guide's five scenes |
| `../web/stage.css`, `../web/js/stage.js` | What every page of scenes shares: plays them with the scroll |
| `../web/js/drip.js` | The ink that drips from the name |
| `../web/js/music.js`, `../web/js/core/tune.js` | The sign-in page's tune: the record player, and the music itself |
| `../web/show.css`, `../web/js/show.js` | The scenes beside "Make an account" |
| `../web/js/session.js` | The recording rules: hold, release, cancel, retry |
| `../web/js/recorder.js` | The microphone |
| `../web/js/page.js` | The letter on the paper: typing out, rolling, the capsule |
| `../web/js/texture.js` | Paints the paper, the machine behind it and the lamp's dark room |
| `../web/js/store.js` | Saves letters in the browser, separately for each account |
| `../web/js/sync.js` | Keeps the browser's letters and the account's the same |
| `../web/js/core/` | Rules that need no browser: the letter, undo, flowchart layout, sounds, voice ink |

Recordings and text are never saved or logged. The server keeps only today's counts, and Supabase keeps
the email, a password hash, the encrypted Groq key and the encrypted letters.
