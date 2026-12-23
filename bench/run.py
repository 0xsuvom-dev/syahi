"""Audio in; transcript, pieces and timings out.

    python bench/run.py bench/clips/en-01.m4a     one clip, printed in full
    python bench/run.py bench/clips               every clip, plus a comparison of both models

If a full run stops at a rate limit, add --resume later to do only the remaining clips.

To test only the speech step, which has its own daily limit:

    python bench/run.py bench/clips --speech-only --model v3

After either of those, repeat only the writing step on the saved transcripts:

    python bench/run.py bench/clips --writing-only --only hi art-08
"""

import argparse
import json
import math
import statistics
import subprocess
import sys
import tempfile
import unicodedata
import wave
from datetime import datetime
from pathlib import Path

import wer
from contracts import COMPOSE_PROMPT, COMPOSE_SCHEMA
from diagram import chart_problem
from groq_client import Groq, GroqError, GroqStop

# The first one, chosen in milestone 1, supplies the transcripts for the writing step.
MODELS = {"v3": "whisper-large-v3", "turbo": "whisper-large-v3-turbo"}
AUDIO_TYPES = {".m4a", ".wav", ".mp3", ".aiff", ".aif", ".caf", ".flac", ".mp4"}
GROUPS = {"en": "English", "hi": "Hinglish", "art": "Tables and flowcharts"}
RESULTS = Path(__file__).parent / "results"
PARTIAL = RESULTS / "raw" / "speech-partial.json"
REWRITTEN = 0.5  # above this loose error rate, Hinglish was probably translated


def to_wav(path):
    """Convert to what the app will send: 16 kHz, mono, 16-bit WAV. Uses macOS's afconvert."""
    with tempfile.TemporaryDirectory() as folder:
        output = Path(folder) / "clip.wav"
        done = subprocess.run(
            ["afconvert", "-f", "WAVE", "-d", "LEI16@16000", "-c", "1", str(path), str(output)],
            capture_output=True, text=True)
        if done.returncode:
            raise GroqError(f"Could not read the audio file: {done.stderr.strip()[:200]}")
        with wave.open(str(output)) as audio:
            seconds = audio.getnframes() / audio.getframerate()
        return output.read_bytes(), seconds


def pieces_problem(pieces):
    """Return why the pieces are unusable, or None. The app would then use the raw transcript."""
    for piece in pieces:
        if piece["type"] == "table":
            if not piece["columns"]:
                return "a table has no columns"
            if any(len(row) != len(piece["columns"]) for row in piece["rows"]):
                return "a table row has the wrong length"
        elif piece["type"] == "diagram":
            problem = chart_problem(piece)
            if problem:
                return problem
    return None


def piece_texts(piece):
    if piece["type"] == "table":
        return piece["columns"] + [cell for row in piece["rows"] for cell in row]
    if piece["type"] == "diagram":
        return [piece["title"]] + [item["label"] for item in piece["nodes"] + piece["edges"]]
    return [piece["text"]]


def language_problem(pieces, reference=""):
    """Return why the output breaks the "Roman Hinglish, not translated" rule, or None.

    Give a reference only for Hinglish text clips. Spotting a translation is a rough guess.
    """
    text = " ".join(part for piece in pieces for part in piece_texts(piece))
    if any(c.isalpha() and "LATIN" not in unicodedata.name(c, "") for c in text):
        return "not in Latin letters"
    if reference:
        counts = wer.errors(reference, text)
        if counts["loose"] > REWRITTEN * counts["words"]:
            return "probably translated"
    return None


def compose(groq, transcript):
    """Devanagari is converted first: the model sometimes copies it instead of converting it."""
    reply, seconds = groq.write_json(
        COMPOSE_PROMPT, wer.romanise_text(transcript), "pieces", COMPOSE_SCHEMA, max_tokens=4096)
    return reply["pieces"], seconds


def read_reference(path):
    file = path.with_suffix(".txt")
    return file.read_text("utf-8").strip() if file.exists() else ""


def write(groq, clip, transcript, reference):
    """Run the writing step and check the result."""
    try:
        pieces, delay = compose(groq, transcript)
    except GroqStop:
        raise
    except GroqError as error:
        return {"error": str(error)}
    return {"delay": round(delay, 3), "pieces": pieces, "problem": pieces_problem(pieces),
            "language_problem": language_problem(
                pieces, reference if clip.startswith("hi-") else "")}


def process(groq, path, models, language, write_from):
    wav, length = to_wav(path)
    result = {"clip": path.stem, "seconds": round(length, 2), "speech": {}}
    reference = read_reference(path)

    for name in models:
        try:
            reply, delay = groq.transcribe(wav, MODELS[name], language)
        except GroqStop:
            raise
        except GroqError as error:
            result["speech"][name] = {"error": str(error)}
            continue
        entry = {"delay": round(delay, 3), "text": reply["text"].strip(),
                 "words": reply.get("words") or []}
        if reference:
            entry["errors"] = wer.errors(reference, entry["text"])
        result["speech"][name] = entry

    speech = result["speech"].get(write_from, {})
    if speech.get("text"):
        result["writing"] = write(groq, path.stem, speech["text"], reference)
    return result


def percentile(values, share):
    """Nearest-rank percentile."""
    ordered = sorted(values)
    return ordered[max(0, math.ceil(share * len(ordered)) - 1)]


def delay_stats(values):
    if not values:
        return None
    return {"median": round(statistics.median(values), 3), "p95": round(percentile(values, 0.95), 3)}


def summarise(results, models, language, write_from):
    """Numbers only, with no dictated text, so the summary is safe to commit."""
    summary = {"date": datetime.now().isoformat(timespec="minutes"), "clips": len(results),
               "language": language, "writing_uses": write_from, "speech": {}}
    for name in models:
        entries = [(r["clip"], r["speech"][name]) for r in results]
        good = [(clip, e) for clip, e in entries if "error" not in e]
        groups = {}
        for prefix, title in [*GROUPS.items(), ("", "All")]:
            counts = [e["errors"] for clip, e in good if "errors" in e
                      and (not prefix or clip.startswith(prefix + "-"))]
            total = sum(c["words"] for c in counts)
            if total:
                groups[title] = {"clips": len(counts)} | {
                    kind: round(sum(c[kind] for c in counts) / total, 3)
                    for kind in ("exact", "loose")}
        summary["speech"][name] = {
            "failed": len(entries) - len(good),
            "in_devanagari": sum(wer.romanise_text(e["text"]) != e["text"] for _, e in good),
            "delay": delay_stats([e["delay"] for _, e in good]), "error_rate": groups}
    writing = [r["writing"] for r in results if "writing" in r]
    summary["writing"] = {
        "delay": delay_stats([w["delay"] for w in writing if "error" not in w]),
        "failed_requests": sum("error" in w for w in writing),
        "unusable_pieces": sum(bool(w.get("problem")) for w in writing),
        "wrong_language": sum(bool(w.get("language_problem")) for w in writing)}
    summary["speech_plus_writing_delay"] = delay_stats(
        [r["speech"][write_from]["delay"] + r["writing"]["delay"] for r in results
         if "delay" in r.get("writing", {})])
    return summary


def print_summary(summary):
    def show(delay):
        return f"median {delay['median']:.2f} s, p95 {delay['p95']:.2f} s" if delay else "no data"

    print(f"\n{summary['clips']} clips")
    for name, data in summary["speech"].items():
        print(f"\n{MODELS[name]}: {show(data['delay'])}, {data['failed']} failed, "
              f"{data['in_devanagari']} with Devanagari")
        for group, rates in data["error_rate"].items():
            print(f"  {group:<22} {rates['clips']:>2} clips  "
                  f"exact {rates['exact']:6.1%}  loose {rates['loose']:6.1%}")
        if not data["error_rate"]:
            print("  no error rate: add a .txt file next to each clip")
    if not summary["writing_uses"]:
        return
    writing = summary["writing"]
    print(f"\nWriting: {show(writing['delay'])}, {writing['failed_requests']} failed, "
          f"{writing['unusable_pieces']} unusable, {writing['wrong_language']} in the wrong language")
    print(f"Speech ({summary['writing_uses']}) + writing: "
          f"{show(summary['speech_plus_writing_delay'])}")


def save(name, data):
    path = RESULTS / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", "utf-8")


def rewrite(groq, folder, model, only, resume=False):
    """Repeat the writing step on transcripts saved by the last full run."""
    saved = RESULTS / "raw" / "speech.json"
    if not saved.exists():
        sys.exit("No saved transcripts. Run the whole folder first.")
    clips = [r for r in json.loads(saved.read_text("utf-8"))
             if r["clip"].startswith(tuple(only or [""])) and r["speech"].get(model, {}).get("text")]
    if not clips:
        sys.exit("No saved transcripts match.")
    results = []
    progress = RESULTS / "raw" / "writing.json"
    if resume and progress.exists():
        wanted = {clip["clip"] for clip in clips}
        results = [r for r in json.loads(progress.read_text("utf-8"))
                   if r["clip"] in wanted and r["transcript_from"] == model
                   and "error" not in r["writing"]]
    finished = {r["clip"] for r in results}
    for clip in clips:
        if clip["clip"] in finished:
            continue
        writing = write(groq, clip["clip"], clip["speech"][model]["text"],
                        read_reference(folder / clip["clip"]))
        results.append({"clip": clip["clip"], "transcript_from": model, "writing": writing})
        save("raw/writing.json", results)
        trouble = writing.get("error") or writing["problem"] or writing["language_problem"]
        print(f"{'FAIL' if trouble else 'pass'}  {clip['clip']}  {trouble or ''}".rstrip())
    passed = sum(not (r["writing"].get("error") or r["writing"]["problem"]
                      or r["writing"]["language_problem"]) for r in results)
    print(f"\n{passed} of {len(results)} passed, written from {MODELS[model]} transcripts")


def load_partial(settings):
    """Clips finished by a stopped run, if it used the same settings."""
    if not PARTIAL.exists():
        return []
    saved = json.loads(PARTIAL.read_text("utf-8"))
    if saved["settings"] != settings:
        sys.exit("The stopped run used different settings. Start again without --resume.")
    return saved["results"]


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("path", type=Path, help="an audio file or a folder of them")
    parser.add_argument("--model", choices=[*MODELS, "both"], default="both")
    parser.add_argument("--language", choices=["en", "hi", "auto"], default="en",
                        help="en (default) also keeps Hinglish in Latin letters")
    parser.add_argument("--resume", action="store_true",
                        help="continue a run that stopped early")
    parser.add_argument("--speech-only", action="store_true", help="skip the writing step")
    parser.add_argument("--writing-only", action="store_true",
                        help="reuse saved transcripts and repeat only the writing step")
    parser.add_argument("--only", nargs="+", metavar="CLIP",
                        help="with --writing-only or --speech-only: clip names, or how they start")
    parser.add_argument("--pause", type=float, default=7,
                        help="seconds between requests to the same model (default 7)")
    args = parser.parse_args()

    models = list(MODELS) if args.model == "both" else [args.model]
    write_from = None if args.speech_only else models[0]
    settings = [models, args.language, args.speech_only]
    if args.writing_only:
        try:
            groq = Groq(args.pause)
            groq.check_key()
            rewrite(groq, args.path, models[0], args.only, args.resume)
        except GroqError as error:
            sys.exit(f"Stopped: {error}")
        return
    if args.path.is_dir():
        clips = sorted(p for p in args.path.iterdir() if p.suffix.lower() in AUDIO_TYPES)
    else:
        clips = [args.path] if args.path.is_file() else []
    if not clips:
        sys.exit(f"No audio found at {args.path}")

    whole_folder = args.path.is_dir()
    if args.only:
        if not args.speech_only:
            sys.exit("--only needs --speech-only or --writing-only")
        clips = [clip for clip in clips if clip.stem.startswith(tuple(args.only))]
        settings.append(args.only)
    results = load_partial(settings) if whole_folder and args.resume else []
    finished = {r["clip"] for r in results}
    clips = [clip for clip in clips if clip.stem not in finished]
    if finished:
        print(f"{len(finished)} clips already done, {len(clips)} to go")
    stopped = None
    try:
        groq = Groq(args.pause)
        groq.check_key()
        for clip in clips:
            print(clip.name)
            try:
                results.append(process(groq, clip, models, args.language, write_from))
            except GroqStop:
                raise
            except GroqError as error:
                sys.exit(f"{clip.name}: {error}")
            if whole_folder:
                save("raw/speech-partial.json",
                     {"settings": settings, "results": results})
    except GroqError as error:
        stopped = str(error)

    if not whole_folder:
        if results:
            print(json.dumps(results[0], ensure_ascii=False, indent=2))
    elif results:
        summary = summarise(results, models, args.language, write_from)
        print_summary(summary)
        if stopped:
            print("\nNot all clips ran. Your last full results are unchanged. "
                  "Run again later with --resume.")
        else:
            save("raw/speech-some.json" if args.only else "raw/speech.json", results)
            PARTIAL.unlink(missing_ok=True)
            if not args.speech_only:
                save("speech-summary.json", summary)
    if stopped:
        sys.exit(f"Stopped: {stopped}")


if __name__ == "__main__":
    main()
