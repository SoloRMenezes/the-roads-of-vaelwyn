#!/bin/zsh
set -e
cd -- "$(dirname -- "$0")"
if curl -fsS --max-time 2 http://127.0.0.1:8765/__vaelwyn_version | grep -q '"project": "vaelwyn"'; then
  open 'http://127.0.0.1:8765/'
  exit 0
fi
exec python3 dev-server.py --open
