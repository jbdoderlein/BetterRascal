#!/usr/bin/env python3
"""Serve BetterRascal with the isolation headers required for interruption."""

import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Cross-Origin-Resource-Policy', 'cross-origin')
        super().end_headers()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8001)
    args = parser.parse_args()
    source = Path(__file__).resolve().parent.parent / "dist"
    if not (source / "index.html").is_file():
        parser.error("dist/index.html is missing. Build the IDE first.")
    handler = partial(Handler, directory=str(source))
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        print(f"Serving BetterRascal at http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
