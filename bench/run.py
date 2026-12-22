"""Audio in; transcript, pieces and timings out.

    python bench/run.py bench/clips/en-01.m4a     one clip, printed in full
    python bench/run.py bench/clips               every clip, plus a comparison of both models
"""

import argparse
import json
import math
import statistics
import subprocess
import sys
import tempfile
import wave
from datetime import datetime
from pathlib import Path

import wer
from contracts import COMPOSE_PROMPT, COMPOSE_SCHEMA
from diagram import chart_problem
from groq_client import Groq, GroqError, GroqStop

MODELS = {"turbo": "whisper-large-v3-turbo", "v3": "whisper-large-v3"}
AUDIO_TYPES = {".m4a", ".wav", ".mp3", ".aiff", ".aif", ".caf", ".flac", ".mp4"}
GROUPS = {"en": "English", "hi": "Hinglish", "art": "Tables and flowcharts"}
RESULTS = Path(__file__).parent / "results"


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


def compose(groq, transcript):
    reply, seconds = groq.write_json(
        COMPOSE_PROMPT, transcript, "pieces", COMPOSE_SCHEMA, max_tokens=4096)
    return reply["pieces"], seconds


def process(groq, path, models, language, write_from):
    wav, length = to_wav(path)
    result = {"clip": path.stem, "seconds": round(length, 2), "speech": {}}
    reference_file = path.with_suffix(".txt")
    reference = reference_file.read_text("utf-8").strip() if reference_file.exists() else ""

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
        try:
            pieces, delay = compose(groq, speech["text"])
            result["writing"] = {"delay": round(delay, 3), "pieces": pieces,
                                 "problem": pieces_problem(pieces)}
        except GroqStop:
            raise
        except GroqError as error:
            result["writing"] = {"error": str(error)}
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
               "language": language or "auto", "writing_uses": write_from, "speech": {}}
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
            "delay": delay_stats([e["delay"] for _, e in good]), "error_rate": groups}
    writing = [r["writing"] for r in results if "writing" in r]
    summary["writing"] = {
        "delay": delay_stats([w["delay"] for w in writing if "error" not in w]),
        "failed_requests": sum("error" in w for w in writing),
        "unusable_pieces": sum(bool(w.get("problem")) for w in writing)}
    summary["speech_plus_writing_delay"] = delay_stats(
        [r["speech"][write_from]["delay"] + r["writing"]["delay"] for r in results
         if "delay" in r.get("writing", {})])
    return summary


def print_summary(summary):
    def show(delay):
        return f"median {delay['median']:.2f} s, p95 {delay['p95']:.2f} s" if delay else "no data"

    print(f"\n{summary['clips']} clips")
    for name, data in summary["speech"].items():
        print(f"\n{MODELS[name]}: {show(data['delay'])}, {data['failed']} failed")
        for group, rates in data["error_rate"].items():
            print(f"  {group:<22} {rates['clips']:>2} clips  "
                  f"exact {rates['exact']:6.1%}  loose {rates['loose']:6.1%}")
        if not data["error_rate"]:
            print("  no error rate: add a .txt file next to each clip")
    writing = summary["writing"]
    print(f"\nWriting: {show(writing['delay'])}, {writing['failed_requests']} failed, "
          f"{writing['unusable_pieces']} unusable")
    print(f"Speech ({summary['writing_uses']}) + writing: "
          f"{show(summary['speech_plus_writing_delay'])}")


def save(name, data):
    path = RESULTS / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", "utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("path", type=Path, help="an audio file or a folder of them")
    parser.add_argument("--model", choices=[*MODELS, "both"], default="both")
    parser.add_argument("--language", choices=["en", "hi"], help="leave out for automatic")
    parser.add_argument("--pause", type=float, default=7,
                        help="seconds between requests to the same model (default 7)")
    args = parser.parse_args()

    models = list(MODELS) if args.model == "both" else [args.model]
    write_from = models[0]
    if args.path.is_dir():
        clips = sorted(p for p in args.path.iterdir() if p.suffix.lower() in AUDIO_TYPES)
    else:
        clips = [args.path] if args.path.is_file() else []
    if not clips:
        sys.exit(f"No audio found at {args.path}")

    results = []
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
            if args.path.is_dir():
                save("raw/speech.json", results)
    except GroqError as error:
        stopped = str(error)

    if not args.path.is_dir():
        if results:
            print(json.dumps(results[0], ensure_ascii=False, indent=2))
    elif results:
        summary = summarise(results, models, args.language, write_from)
        print_summary(summary)
        if stopped:
            print("\nNot all clips ran, so speech-summary.json was not updated.")
        else:
            save("speech-summary.json", summary)
    if stopped:
        sys.exit(f"Stopped: {stopped}")


if __name__ == "__main__":
    main()
