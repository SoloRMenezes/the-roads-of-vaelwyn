"""Route published runtime assets to GitHub Pages without storing local copies."""
import json
import os
from pathlib import Path
from urllib.parse import quote

REMOTE = 'https://solormenezes.github.io/the-roads-of-vaelwyn/'


def published_assets(root):
    return frozenset(json.loads((Path(root) / 'remote-assets.json').read_text()))


def remote_asset_url(request_path, published, local_only=False):
    if local_only or not request_path.startswith('/assets/'):
        return None
    name = request_path[1:]
    # The published build optimises this texture to WebP.
    if name == 'assets/cobblestone.png':
        name = 'assets/cobblestone.webp'
    if name not in published:
        return None
    return REMOTE + quote(name, safe='/')


def local_assets_requested():
    return os.environ.get('VAELWYN_LOCAL_ASSETS', '').lower() in {'1', 'true', 'yes'}
