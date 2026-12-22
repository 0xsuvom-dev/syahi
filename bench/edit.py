"""Test spoken flowchart commands.

    python bench/edit.py --check          check commands.json itself, without using the API
    python bench/edit.py                  run all commands through Groq and score them
    python bench/edit.py --only hi-03     run one command
"""

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

from contracts import EDIT_PROMPT, EDIT_SCHEMA
from diagram import InvalidEdit, apply_operations, chart_problem, describe, signature
from groq_client import WRITER_MODEL, Groq, GroqError, GroqStop
from run import delay_stats, save

COMMANDS = Path(__file__).parent / "commands.json"
TARGET = 27


def load():
    data = json.loads(COMMANDS.read_text("utf-8"))
    return data["charts"], data["commands"]


def check_file(charts, commands):
    """Return problems in commands.json: each reference answer must produce its expected chart."""
    problems = [f"chart {name}: {chart_problem(chart)}"
                for name, chart in charts.items() if chart_problem(chart)]
    if len({c["id"] for c in commands}) != len(commands):
        problems.append("two commands share an ID")
    for command in commands:
        if command["expected"] is None:
            if command["operations"]:
                problems.append(f"{command['id']}: an unclear command must have no operations")
            continue
        if chart_problem(command["expected"]):
            problems.append(f"{command['id']}: expected chart: {chart_problem(command['expected'])}")
            continue
        try:
            result = apply_operations(charts[command["chart"]], command["operations"])
        except InvalidEdit as error:
            problems.append(f"{command['id']}: {error}")
            continue
        if signature(result) != signature(command["expected"]):
            problems.append(f"{command['id']}: operations do not give the expected chart")
    return problems


def judge(chart, command, reply):
    """Return None for a pass, or the reason for a failure."""
    question = (reply["question"] or "").strip()
    if command["expected"] is None:
        if question and not reply["operations"]:
            return None
        return "should have asked a question and changed nothing"
    if question:
        return f"asked instead: {question}"
    if not reply["operations"]:
        return "returned no operations"
    try:
        result = apply_operations(chart, reply["operations"])
    except InvalidEdit as error:
        return f"invalid edit: {error}"
    if signature(result, command.get("accept")) != signature(command["expected"]):
        return f"wrong chart: {describe(result)}"
    return None


def request_edit(groq, chart, text):
    message = f"Flowchart:\n{json.dumps(chart, ensure_ascii=False)}\n\nSpoken command:\n{text}"
    return groq.write_json(EDIT_PROMPT, message, "diagram_edit", EDIT_SCHEMA, max_tokens=2048)


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="only check commands.json")
    parser.add_argument("--only", metavar="ID", help="run one command")
    parser.add_argument("--pause", type=float, default=7,
                        help="seconds between requests (default 7)")
    args = parser.parse_args()

    charts, commands = load()
    problems = check_file(charts, commands)
    if problems:
        sys.exit("commands.json has problems:\n" + "\n".join(problems))
    if args.check:
        unclear = sum(c["expected"] is None for c in commands)
        hinglish = sum(c["language"] == "hinglish" for c in commands)
        print(f"commands.json is fine: {len(commands)} commands, "
              f"{hinglish} Hinglish, {unclear} unclear")
        return
    if args.only:
        commands = [c for c in commands if c["id"] == args.only]
        if not commands:
            sys.exit(f"No command with ID {args.only}")

    results = []
    try:
        groq = Groq(args.pause)
        groq.check_key()
        for command in commands:
            chart = charts[command["chart"]]
            reply, delay = None, None
            try:
                reply, delay = request_edit(groq, chart, command["command"])
                failure = judge(chart, command, reply)
            except GroqStop:
                raise
            except GroqError as error:
                failure = str(error)
            results.append({"id": command["id"], "passed": failure is None, "failure": failure,
                            "delay": delay, "reply": reply})
            print(f"{'pass' if failure is None else 'FAIL'}  {command['id']}  {command['command']}")
            if failure:
                print(f"      {failure}")
    except GroqError as error:
        sys.exit(f"Stopped after {len(results)} of {len(commands)} commands: {error}")

    if args.only:
        print(json.dumps(results[0]["reply"], ensure_ascii=False, indent=2))
        return
    passed = sum(r["passed"] for r in results)
    delay = delay_stats([r["delay"] for r in results if r["delay"] is not None])
    save("raw/edits.json", results)
    save("edit-summary.json", {
        "date": datetime.now().isoformat(timespec="minutes"), "model": WRITER_MODEL,
        "passed": passed, "total": len(results), "delay": delay,
        "failed_ids": [r["id"] for r in results if not r["passed"]]})
    print(f"\n{passed} of {len(results)} passed (target {TARGET})")
    if delay:
        print(f"Delay: median {delay['median']:.2f} s, p95 {delay['p95']:.2f} s")
    sys.exit(passed < TARGET)


if __name__ == "__main__":
    main()
