"""Loopback-only PlayCanvas preview with browser reload on source changes."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit
import argparse
import hashlib
import json
import os
import webbrowser
from asset_routing import published_assets, remote_asset_url, local_assets_requested

ROOT = Path(__file__).resolve().parent
PUBLISHED_ASSETS = published_assets(ROOT)
MANIFEST_TIME = (ROOT / 'remote-assets.json').stat().st_mtime_ns
LOCAL_ASSETS = local_assets_requested()
IGNORED = {'.git', 'node_modules', '__pycache__', 'shots', 'assets'}
BLOCKED = {'.zip', '.rar', '.7z', '.env'}
WATCHED = {'.html', '.js', '.mjs', '.cjs', '.css', '.json', '.glb', '.gltf',
           '.png', '.jpg', '.jpeg', '.webp', '.ogg', '.wav', '.mp3', '.wasm'}
RELOAD = b"""<script>(()=>{let version;async function check(){try{const r=await fetch('/__vaelwyn_version',{cache:'no-store'});if(!r.ok)return;const v=(await r.json()).version;if(version&&version!==v){location.reload();return;}version=v;}catch{} }check();setInterval(check,1500);})();</script>"""

def version():
    h = hashlib.sha256()
    for folder, dirs, names in os.walk(ROOT):
        dirs[:] = sorted(d for d in dirs if d not in IGNORED and not d.startswith('.'))
        for name in sorted(names):
            p = Path(folder) / name
            if name.startswith('.') or name in {'overview.png', 'walk.png'} or p.suffix.lower() not in WATCHED:
                continue
            try:
                s = p.stat()
                h.update(f'{p.relative_to(ROOT)}:{s.st_mtime_ns}:{s.st_size}'.encode())
            except FileNotFoundError:
                pass
    return h.hexdigest()

class Server(ThreadingHTTPServer):
    # socketserver's default backlog of 5 drops Chrome's parallel asset requests
    request_queue_size = 128
    daemon_threads = True


class Handler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def redirect_published_asset(self, path):
        global PUBLISHED_ASSETS, MANIFEST_TIME
        stamp = (ROOT / 'remote-assets.json').stat().st_mtime_ns
        if stamp != MANIFEST_TIME:
            PUBLISHED_ASSETS = published_assets(ROOT)
            MANIFEST_TIME = stamp
        url = remote_asset_url(path, PUBLISHED_ASSETS, LOCAL_ASSETS)
        if not url:
            return False
        self.send_response(307)
        self.send_header('Location', url)
        self.send_header('Content-Length', '0')
        self.end_headers()
        return True

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if self.redirect_published_asset(path):
            return
        if path == '/__vaelwyn_version':
            data = json.dumps({'project': 'vaelwyn', 'version': version()}).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if path == '/':
            self.path = '/index.html'
            path = '/index.html'
        p = Path(self.translate_path(path)).resolve()
        if (not p.is_relative_to(ROOT) or any(x.startswith('.') for x in Path(path).parts)
                or p.suffix.lower() in BLOCKED or not p.is_file()):
            self.send_error(404)
            return
        if p.suffix.lower() == '.html':
            data = p.read_bytes()
            pos = data.lower().rfind(b'</body>')
            if pos < 0:
                pos = data.lower().rfind(b'</html>')
            if pos < 0:
                pos = len(data)
            data = data[:pos] + RELOAD + data[pos:]
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        super().do_GET()

    def do_HEAD(self):
        if not self.redirect_published_asset(unquote(urlsplit(self.path).path)):
            self.send_error(405)

    def log_message(self, fmt, *args):
        if '__vaelwyn_version' not in self.path:
            super().log_message(fmt, *args)

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--open', action='store_true')
    args = parser.parse_args()
    with Server(('127.0.0.1', args.port), Handler) as server:
        url = f'http://127.0.0.1:{args.port}/'
        mode = 'local assets' if LOCAL_ASSETS else 'GitHub Pages assets'
        print(f'Vaelwyn live preview: {url} ({mode})', flush=True)
        if args.open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
