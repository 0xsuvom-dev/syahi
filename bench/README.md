# Syahi benchmarks

These scripts test the speech and writing models before the Mac app is built.
Run every command from the main `syahi` folder, in the same Terminal window.

## 1. Install (once)

```sh
python3 -m venv .venv
.venv/bin/pip install -r bench/requirements.txt
```

## 2. Load your Groq key (each new Terminal window)

Type this, press Return, paste the key, and press Return again. Nothing appears while you paste.

```sh
read -s "GROQ_API_KEY?Groq key: " && export GROQ_API_KEY
```

## 3. Test flowchart commands (about 5 minutes)

```sh
.venv/bin/python bench/edit.py
```

`--only hi-03` runs one command and prints the model's reply.

## 4. Test your recordings (about 5 minutes for 30 clips)

Put clips in `bench/clips/`, named `en-01.m4a`, `hi-01.m4a` or `art-01.m4a` (tables and
flowcharts). Next to each, save what was really said, in Latin letters, as `en-01.txt`.

```sh
.venv/bin/python bench/run.py bench/clips/en-01.m4a   # one clip, printed in full
.venv/bin/python bench/run.py bench/clips             # all clips, both Whisper models
```

If it stops at a rate limit, run it again later with `--resume` to do only the remaining clips.

To test only the speech step, which has its own daily limit:

```sh
.venv/bin/python bench/run.py bench/clips --speech-only --model v3
```

To repeat only the writing step on the saved transcripts, which is quicker and uses fewer requests:

```sh
.venv/bin/python bench/run.py bench/clips --writing-only --only hi art-08
```

**Exact** error rate counts every spelling difference. **Loose** accepts words that are at least
60% similar, and split words such as "flow chart". Use it for Hinglish, where "zaruri" and
"zaroori" are both right.

Delays are measured from this computer and leave out time spent waiting for rate limits.

## Decision: `whisper-large-v3`

Chosen over turbo because its Hinglish mistakes changed the meaning less often, for about 0.2 s more
delay. The scores are in `results/speech-summary.json`, measured before the two settings below.

On its own, Whisper wrote Hinglish in Devanagari, which lost the English spellings. Two settings
fixed that on the 13 Hinglish clips, with no translation: a short Hinglish style example sent as
`prompt`, and `language` set to `en`. `wer.romanise_text` converts any Devanagari that still appears.

| 10 Hinglish clips, v3 | Exact | Loose |
|---|---|---|
| Automatic language, no example | 48.5% | 14.5% |
| Automatic language, with example | 30.3% | 11.5% |
| English, with example | 19.4% | 7.9% |

## Files

| File | Purpose |
|---|---|
| `results/speech-summary.json`, `results/edit-summary.json` | Scores only, safe to commit |
| `results/raw/`, `clips/` | Your words and voice, ignored by Git |
| `commands.json` | 30 test commands with expected charts, also used later by the Swift tests |

## Tests without the API

```sh
.venv/bin/python bench/test_bench.py
.venv/bin/python bench/edit.py --check
```
