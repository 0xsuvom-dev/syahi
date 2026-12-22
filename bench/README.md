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

**Exact** error rate counts every spelling difference. **Loose** accepts words that are at least
60% similar, and split words such as "flow chart". Use it for Hinglish, where "zaruri" and
"zaroori" are both right.

Delays are measured from this computer and leave out time spent waiting for rate limits.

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
