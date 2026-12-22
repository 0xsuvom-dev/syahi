"""Offline tests: python bench/test_bench.py"""

import copy
import os
import struct
import tempfile
import unittest
import wave
from pathlib import Path
from unittest import mock

import edit
import run
import wer
from diagram import InvalidEdit, apply_operations, chart_problem, signature
from groq_client import Groq, GroqError, GroqStop


def chart(labels, edges):
    """chart("ab", ["ab"]) is two boxes, a and b, joined by an arrow."""
    return {"title": "", "nodes": [{"id": c, "label": c, "shape": "box"} for c in labels],
            "edges": [{"from": e[0], "to": e[1], "label": e[2:]} for e in edges]}


def op(name, node=None, to=None, label=None, shape=None, new_id=None):
    return {"op": name, "node": node, "to": to, "label": label, "shape": shape, "new_id": new_id}


class Operations(unittest.TestCase):
    def gives(self, before, operations, after):
        original = copy.deepcopy(before)
        self.assertEqual(signature(apply_operations(before, operations)), signature(after))
        self.assertEqual(before, original, "the original chart must not change")

    def fails(self, before, *operations):
        original = copy.deepcopy(before)
        with self.assertRaises(InvalidEdit):
            apply_operations(before, list(operations))
        self.assertEqual(before, original)

    def test_add_node(self):
        self.gives(chart("a", []), [op("add_node", label="b")], chart("ab", []))

    def test_insert_after(self):
        insert = [op("insert_after", "a", label="x")]
        self.gives(chart("a", []), insert, chart("ax", ["ax"]))
        self.gives(chart("ab", ["abyes"]), insert, chart("abx", ["axyes", "xb"]))
        self.fails(chart("abc", ["ab", "ac"]), *insert)

    def test_insert_between(self):
        self.gives(chart("abc", ["ab", "ac"]), [op("insert_between", "a", "c", label="x")],
                   chart("abcx", ["ab", "ax", "xc"]))
        self.fails(chart("ab", ["ab"]), op("insert_between", "b", "a", label="x"))

    def test_rename_and_shape(self):
        self.gives(chart("ab", ["ab"]), [op("rename_node", "a", label="z")], chart("zb", ["zb"]))
        result = apply_operations(chart("a", []), [op("set_shape", "a", shape="diamond")])
        self.assertEqual(result["nodes"][0]["shape"], "diamond")
        self.fails(chart("a", []), op("rename_node", "a", label="  "))
        self.fails(chart("a", []), op("set_shape", "a"))

    def test_remove_node(self):
        remove = [op("remove_node", "b")]
        self.gives(chart("abc", ["ab", "bc"]), remove, chart("ac", ["ac"]))
        self.gives(chart("abcd", ["ab", "bc", "bd"]), remove, chart("acd", []))
        self.gives(chart("abc", ["ab", "bc", "ac"]), remove, chart("ac", ["ac"]))
        self.gives(chart("ab", ["ab", "ba"]), remove, chart("a", []))
        self.fails(chart("b", []), *remove)

    def test_connect_and_disconnect(self):
        self.gives(chart("ab", []), [op("connect", "a", "b", label="yes")], chart("ab", ["abyes"]))
        self.gives(chart("ab", ["ab"]), [op("disconnect", "a", "b")], chart("ab", []))
        self.fails(chart("ab", ["ab"]), op("connect", "a", "b"))
        self.fails(chart("ab", []), op("connect", "a", "a"))
        self.fails(chart("ab", ["ab"]), op("disconnect", "b", "a"))

    def test_temporary_ids(self):
        self.gives(chart("a", []), [op("insert_after", "a", label="x", new_id="new1"),
                                    op("insert_after", "new1", label="y", new_id="new2")],
                   chart("axy", ["ax", "xy"]))
        self.fails(chart("a", []), op("add_node", label="x", new_id="a"))

    def test_all_or_nothing(self):
        self.fails(chart("ab", ["ab"]), op("remove_node", "a"), op("remove_node", "missing"))
        self.fails(chart("abcdefghijkl", []), op("add_node", label="x"))


class CommandsFile(unittest.TestCase):
    def test_file_matches_the_prd(self):
        charts, commands = edit.load()
        self.assertEqual(edit.check_file(charts, commands), [])
        self.assertEqual(len(commands), 30)
        self.assertGreaterEqual(sum(c["language"] == "hinglish" for c in commands), 15)
        self.assertEqual(sum(c["expected"] is None for c in commands), 5)

    def test_judging(self):
        charts, commands = edit.load()
        clear = commands[0]
        unclear = next(c for c in commands if c["expected"] is None)
        right = {"operations": clear["operations"], "question": None}
        asks = {"operations": [], "question": "Which one?"}
        silent = {"operations": [], "question": None}
        self.assertIsNone(edit.judge(charts[clear["chart"]], clear, right))
        self.assertIsNotNone(edit.judge(charts[clear["chart"]], clear, asks))
        self.assertIsNotNone(edit.judge(charts[clear["chart"]], clear, silent))
        self.assertIsNone(edit.judge(charts[unclear["chart"]], unclear, asks))
        self.assertIsNotNone(edit.judge(charts[unclear["chart"]], unclear, silent))


class ErrorRate(unittest.TestCase):
    def test_counts(self):
        self.assertEqual(wer.errors("one two three four", "One, too three!"),
                         {"words": 4, "exact": 2, "loose": 1})
        self.assertEqual(wer.errors("hello", ""), {"words": 1, "exact": 1, "loose": 1})

    def test_split_words_are_loose_matches(self):
        self.assertEqual(wer.errors("make a flowchart now", "make a flow chart now"),
                         {"words": 4, "exact": 2, "loose": 0})
        self.assertEqual(wer.errors("make a flow chart", "make a flowchart")["loose"], 0)

    def test_devanagari(self):
        self.assertEqual(wer.words("कल मिलते हैं, करना।"), ["kal", "milte", "hain", "karna"])
        self.assertEqual(wer.errors("kal meeting hai", "कल मीटिंग है")["loose"], 0)


class Pieces(unittest.TestCase):
    def test_problems(self):
        table = {"type": "table", "columns": ["a", "b"], "rows": [["1", "2"]]}
        self.assertIsNone(run.pieces_problem([{"type": "text", "text": "hi"}, table]))
        self.assertIsNotNone(run.pieces_problem([{**table, "rows": [["1"]]}]))
        self.assertIsNotNone(run.pieces_problem([{"type": "diagram", **chart("ab", ["ac"])}]))
        self.assertIsNotNone(chart_problem(chart("ab", ["ab", "ab"])))


class Reply:
    def __init__(self, status=200, body=None, headers=None):
        self.status_code, self.body, self.headers = status, body or {}, headers or {}
        self.ok = status < 400

    def json(self):
        return self.body


class Client(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.dict(os.environ, {"GROQ_API_KEY": "test-secret"})
        patcher.start()
        self.addCleanup(patcher.stop)
        self.groq = Groq()

    def answer(self, *replies):
        self.groq.session.request = mock.Mock(side_effect=replies)

    def test_rate_limit_waits_then_retries(self):
        self.answer(Reply(429, headers={"retry-after": "3"}), Reply(body={"text": "hi"}))
        with mock.patch("groq_client.time.sleep") as sleep, mock.patch("builtins.print"):
            reply, _ = self.groq.transcribe(b"", "whisper-large-v3")
        self.assertEqual(reply["text"], "hi")
        sleep.assert_any_call(3.5)

    def test_errors_never_show_the_key(self):
        cases = [(Reply(401), GroqStop), (Reply(429, headers={"retry-after": "900"}), GroqStop),
                 (Reply(400, {"error": {"message": "bad schema"}}), GroqError)]
        for reply, kind in cases:
            self.answer(reply)
            with self.assertRaises(kind) as caught:
                self.groq.check_key()
            self.assertNotIn("test-secret", str(caught.exception))

    def test_missing_key(self):
        with mock.patch.dict(os.environ, {"GROQ_API_KEY": ""}), self.assertRaises(GroqStop):
            Groq()


class WholeRun(unittest.TestCase):
    def test_clip_to_summary(self):
        class FakeGroq:
            def transcribe(self, wav, model, language):
                return {"text": "kal milte hain", "words": []}, 0.5

            def write_json(self, *args, **kwargs):
                return {"pieces": [{"type": "text", "text": "Kal milte hain."}]}, 0.25

        with tempfile.TemporaryDirectory() as folder:
            clip = Path(folder) / "hi-01.wav"
            with wave.open(str(clip), "wb") as audio:
                audio.setnchannels(2)
                audio.setsampwidth(2)
                audio.setframerate(44100)
                audio.writeframes(struct.pack("<hh", 0, 0) * 44100)
            clip.with_suffix(".txt").write_text("um kal milte hain")
            result = run.process(FakeGroq(), clip, ["turbo", "v3"], None, "turbo")
        summary = run.summarise([result], ["turbo", "v3"], None, "turbo")
        self.assertAlmostEqual(result["seconds"], 1, places=1)
        self.assertEqual(summary["speech"]["v3"]["error_rate"]["Hinglish"]["exact"], 0.25)
        self.assertEqual(summary["speech_plus_writing_delay"]["median"], 0.75)
        self.assertNotIn("milte", str(summary))


if __name__ == "__main__":
    unittest.main()
