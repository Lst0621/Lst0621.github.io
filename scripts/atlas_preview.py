"""Serve the built site locally and read public Strava route embeds on the same origin.

Run python3 scripts/atlas_preview.py after the site's TypeScript build.
GitHub Pages has no server-side routes. There, use a saved embed, GPX or Strava API.
"""
from http.client import HTTPSConnection
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
HOST, PORT = "127.0.0.1", 8673


class Preview(SimpleHTTPRequestHandler):
    def __init__(self, *args):
        super().__init__(*args, directory=ROOT)

    def do_GET(self):
        if self.headers.get("Host") != f"{HOST}:{PORT}":
            return self.send_error(403)
        match = re.fullmatch(r"/_atlas/routes/([1-9]\d{0,19})", self.path)
        if not match:
            return super().do_GET()
        if self.headers.get("X-Atlas") != "route":
            return self.send_error(403)
        # One fixed origin and path. No cookies, credentials, or redirect following.
        conn = HTTPSConnection("strava-embeds.com", timeout=12)
        try:
            conn.request("GET", "/route/" + match[1])
            response = conn.getresponse()
            if response.status != 200:
                return self.send_error(404)
            page = response.read(8 * 1024 * 1024)
        except OSError:
            return self.send_error(502)
        finally:
            conn.close()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(page)))
        self.end_headers()
        self.wfile.write(page)


if __name__ == "__main__":
    print(f"http://{HOST}:{PORT}/article/atlas.html", flush=True)
    ThreadingHTTPServer((HOST, PORT), Preview).serve_forever()
