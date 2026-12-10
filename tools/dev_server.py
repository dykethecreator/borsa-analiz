"""Local development server: serves the app AND emulates worker/yahoo-proxy.js under /yproxy/.

Usage:  python tools/dev_server.py [port]
Then in the app's settings set the proxy URL to  http://localhost:<port>/yproxy
Only the same two Yahoo paths as the Cloudflare Worker are forwarded.
"""
import http.server
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
UPSTREAM = "https://query1.finance.yahoo.com"
ALLOWED = [re.compile(r"^/v8/finance/chart/[A-Za-z0-9.\-=%^]{1,24}$"), re.compile(r"^/v1/finance/search$")]
UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        if not self.path.startswith("/yproxy/"):
            return super().do_GET()
        rest = self.path[len("/yproxy"):]
        path = rest.split("?", 1)[0]
        if not any(r.match(path) for r in ALLOWED):
            self.send_error(404)
            return
        # Yahoo rejects Python's TLS fingerprint with 429, so fetch through curl like a browser would.
        try:
            out = subprocess.run(
                ["curl", "-s", "-m", "15", "-A", UA, "-w", "\n%{http_code}", UPSTREAM + rest],
                capture_output=True, timeout=20, check=False,
            ).stdout
            body, _, code = out.rpartition(b"\n")
            status = int(code) if code.strip().isdigit() and int(code) > 0 else 502
        except Exception as e:  # curl missing or timed out
            status, body = 502, str(e).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    http.server.SimpleHTTPRequestHandler.extensions_map[".webmanifest"] = "application/manifest+json"
    http.server.SimpleHTTPRequestHandler.extensions_map[".js"] = "text/javascript"
    print(f"Serving {ROOT} on http://localhost:{port}  (Yahoo proxy at /yproxy)")
    http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
