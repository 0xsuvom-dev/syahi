# Syahi website and server

The site is in `web/`. This folder holds the small server that hosts it and talks to Groq, so users
never need a key. For now it runs on your Mac only.

## 1. Install (once)

```sh
cd ~/Desktop/syahi/server
npm install
```

## 2. Load your Groq key (each new Terminal window)

Press Return, paste the key (nothing shows), and press Return again.

```sh
read -s "GROQ_API_KEY?Groq key: " && export GROQ_API_KEY
```

## 3. Start

```sh
npm start
```

Open <http://localhost:8787> in your browser. Press `Ctrl+C` in Terminal to stop.

Each recording uses one speech request, and usually one writing request, from your Groq account.

## Checks (no key needed)

```sh
npm test                # the rules, limits and failures
npm run check:browser   # the whole thing in Chrome, with a pretend microphone and Groq (Mac only)
npm run check:letters   # letters, stamps, saving and backups in real Chrome, no key needed
```

## Where things are

| File | Purpose |
|---|---|
| `src/api.js` | Checks each request and runs the three jobs: `transcribe`, `write` and `edit` |
| `src/groq.js` | Talks to Groq. The only file that uses the key |
| `src/contracts.js` | Prompts and schemas, kept the same as `bench/contracts.py` |
| `src/usage.js` | Daily limits. Set the numbers in `wrangler.jsonc` |
| `../web/js/session.js` | The recording rules: hold, release, cancel, retry |
| `../web/js/recorder.js` | The microphone |
| `../web/js/page.js` | The letter on the paper: typing out, rolling, the capsule |
| `../web/js/texture.js` | Paints the paper, the machine behind it and the lamp's dark room |
| `../web/js/store.js` | Saves letters in the browser |
| `../web/js/core/` | Rules that need no browser: the letter, undo, flowchart layout, sounds, voice ink |

Recordings and text are never saved or logged. The server keeps only today's counts.
