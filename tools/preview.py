"""Render the built client locally, with the API mocked.

Reddit's anonymous-access guard blocks this machine at the IP layer, so the only way to *look* at
the UI before spending an upload + install cycle is to serve `dist/client` here and answer
`/api/daily` and `/api/guess` from memory.

This is a layout harness, not a test: it proves nothing about the server, only about what the two
screens look like.  →  python tools/preview.py  then open http://127.0.0.1:8788/
"""

import json
import os
import posixpath
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dist", "client")
PORT = 8788

PRE = {
    "type": "daily",
    "date": "2026-12-05",
    "comment": (
        "Doctors of Reddit, what's the dumbest thing you've seen a patient do? "
        "I'll start: a man came in with a fork lodged in his foot because he was trying to "
        "test whether his new steel-toe boots were actually steel-toe."
    ),
    "truncated": True,
    "bands": [
        {"lo": 0, "hi": 310},
        {"lo": 310, "hi": 590},
        {"lo": 590, "hi": 1100},
        {"lo": 1100, "hi": None},
    ],
    "source": {
        "subreddit": "AskReddit",
        "author": "mostlyharmless42",
        "postTitle": "Doctors of Reddit, what's the dumbest thing you've seen a patient do?",
        "permalink": "https://www.reddit.com/r/AskReddit/",
    },
    "streak": 3,
    "alreadyGuessed": False,
    "chosen": None,
    "correctIndex": None,
    "actualScore": None,
    "distribution": None,
}

ANSWER = 742
CORRECT = 2
DIST = [3, 9, 14, 6]

state = {"guessed": False, "chosen": None}


def current():
    body = json.loads(json.dumps(PRE))
    if not state["guessed"]:
        return body
    body.update(
        alreadyGuessed=True,
        chosen=state["chosen"],
        correctIndex=CORRECT,
        actualScore=ANSWER,
        distribution=DIST,
        streak=4 if state["chosen"] == CORRECT else 1,
    )
    return body


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, *a):  # keep the console readable
        pass

    def _json(self, payload, code=200):
        raw = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/daily":
            return self._json(current())
        if path == "/api/reset":
            state.update(guessed=False, chosen=None)
            return self._json({"ok": True})
        if path in ("/", ""):
            self.path = "/splash.html"
        return super().do_GET()

    def do_POST(self):
        path = self.path.split("?")[0]
        if path == "/api/guess":
            n = int(self.headers.get("Content-Length") or 0)
            try:
                index = int(json.loads(self.rfile.read(n) or b"{}").get("index"))
            except Exception:
                return self._json({"status": "error", "message": "bad index"}, 400)
            if not state["guessed"]:
                state.update(guessed=True, chosen=index)
            return self._json(current())
        return self._json({"status": "error"}, 404)

    def translate_path(self, path):
        # SimpleHTTPRequestHandler already resolves against `directory`; keep query strings out.
        return super().translate_path(posixpath.normpath(path.split("?")[0]))


if __name__ == "__main__":
    print(f"preview  http://127.0.0.1:{PORT}/  (splash)   /game.html  (game)")
    print(f"root     {ROOT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
