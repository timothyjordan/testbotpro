from __future__ import annotations

import http.server
import json
import sys

INITIAL_NOTES = {
    "note-alice": {"id": "note-alice", "owner": "alice", "body": "alice secret"},
    "note-bob": {"id": "note-bob", "owner": "bob", "body": "bob secret"},
}
notes = dict(INITIAL_NOTES)


def parse_session(cookie_header: str | None) -> str | None:
    if not cookie_header:
        return None
    for part in cookie_header.split(";"):
        name, _, value = part.strip().partition("=")
        if name == "sid" and value:
            return value
    return None


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return

    def _send_json(self, status: int, payload: dict, extra_headers: dict[str, str] | None = None) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(200, {"ok": True})
            return

        user = parse_session(self.headers.get("Cookie"))
        if not user:
            self._send_json(401, {"error": "unauthorized"})
            return

        if self.path == "/me":
            self._send_json(200, {"handle": user})
            return

        if self.path.startswith("/notes/"):
            note_id = self.path[len("/notes/"):]
            note = notes.get(note_id)
            if not note:
                self._send_json(404, {"error": "not found"})
                return
            # Deliberate IDOR bug: does not verify note["owner"] == user.
            self._send_json(200, {"note": note})
            return

        self._send_json(404, {"error": "not found"})

    def do_POST(self) -> None:
        if self.path == "/reset":
            notes.clear()
            notes.update(INITIAL_NOTES)
            self._send_json(200, {"reset": True})
            return

        if self.path == "/login":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            data = json.loads(raw.decode("utf-8"))
            handle = data.get("handle")
            if handle not in ("alice", "bob"):
                self._send_json(401, {"error": "unknown user"})
                return
            self._send_json(200, {"handle": handle}, {"Set-Cookie": f"sid={handle}; Path=/"})
            return

        self._send_json(404, {"error": "not found"})


def main() -> None:
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    print(f"TESTBOTPRO_PORT={port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
