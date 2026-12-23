"""Small Groq client. The API key is read from GROQ_API_KEY and is never printed."""

import json
import os
import time

import requests

from contracts import SPEECH_PROMPT

BASE_URL = "https://api.groq.com/openai/v1"
WRITER_MODEL = "openai/gpt-oss-20b"
TIMEOUT_SECONDS = 20
MAX_WAIT_SECONDS = 120
MAX_ATTEMPTS = 5


class GroqError(Exception):
    """One request failed. Other requests may still work."""


class GroqStop(GroqError):
    """Continuing is pointless: bad key, or a long rate limit."""


class Groq:
    def __init__(self, pause=0.0):
        key = os.environ.get("GROQ_API_KEY", "").strip()
        if not key:
            raise GroqStop("GROQ_API_KEY is not set. See bench/README.md, step 2.")
        self.session = requests.Session()
        self.session.headers["Authorization"] = f"Bearer {key}"
        self.pause = pause
        self.last_request = {}  # model -> time of its last request

    def _send(self, method, path, model=None, **kwargs):
        """Return (reply, seconds). Seconds cover the successful attempt only, not waiting."""
        for _ in range(MAX_ATTEMPTS):
            if model in self.last_request:
                time.sleep(max(0, self.last_request[model] + self.pause - time.monotonic()))
            started = time.monotonic()
            if model:
                self.last_request[model] = started
            try:
                response = self.session.request(
                    method, BASE_URL + path, timeout=TIMEOUT_SECONDS, **kwargs)
            except requests.RequestException as error:
                raise GroqError(f"Network problem: {type(error).__name__}") from None
            seconds = time.monotonic() - started

            if response.status_code == 429:
                wait = float(response.headers.get("retry-after") or 10)
                if wait > MAX_WAIT_SECONDS:
                    raise GroqStop(f"Rate limit reached. Try again in {wait / 60:.0f} minutes.")
                print(f"  rate limit, waiting {wait:.0f} s")
                time.sleep(wait + 0.5)
                continue
            if response.status_code == 401:
                raise GroqStop("Groq rejected the API key (HTTP 401).")
            if not response.ok:
                raise GroqError(f"HTTP {response.status_code}: {_error_message(response)}")
            return response.json(), seconds
        raise GroqStop("Still rate limited after several tries. Try again later.")

    def check_key(self):
        """Checks the key, and opens the connection so the first timing is not unfairly slow."""
        self._send("GET", "/models")

    def transcribe(self, wav, model, language="en"):
        fields = {
            "model": model,
            "response_format": "verbose_json",
            "timestamp_granularities[]": "word",
            "temperature": "0",
            "prompt": SPEECH_PROMPT,
        }
        if language != "auto":
            fields["language"] = language
        return self._send("POST", "/audio/transcriptions", model=model,
                          data=fields, files={"file": ("clip.wav", wav, "audio/wav")})

    def write_json(self, system, user, schema_name, schema, max_tokens):
        """Ask the writing model for JSON that follows a strict schema."""
        reply, seconds = self._send("POST", "/chat/completions", model=WRITER_MODEL, json={
            "model": WRITER_MODEL,
            "temperature": 0,
            "reasoning_effort": "low",
            "include_reasoning": False,
            "max_completion_tokens": max_tokens,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": schema_name, "strict": True, "schema": schema},
            },
        })
        choice = reply["choices"][0]
        if choice.get("finish_reason") == "length":
            raise GroqError("The reply was cut off by max_completion_tokens.")
        try:
            return json.loads(choice["message"]["content"]), seconds
        except (TypeError, ValueError):
            raise GroqError("The reply was not valid JSON.") from None


def _error_message(response):
    try:
        return str(response.json()["error"]["message"])[:300]
    except (ValueError, KeyError, TypeError):
        return "no details"
