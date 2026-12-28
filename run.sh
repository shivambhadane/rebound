#!/usr/bin/env bash
# Starts Rebound on this computer. The first run also sets it up.
#   ./run.sh          http://localhost:8000
#   ./run.sh 8001     another port
#   ./run.sh test     run the tests instead
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -x .venv/bin/python ]; then
  echo "Setting up for the first time…"
  python3 -m venv .venv
fi

needs=requirements.txt
[ "${1:-}" = test ] && needs=requirements-dev.txt
# Install again only when the list has changed.
if ! cmp -s "$needs" ".venv/$needs"; then
  .venv/bin/python -m pip install -q -r "$needs"
  cp "$needs" ".venv/$needs"
fi

if [ "${1:-}" = test ]; then
  exec .venv/bin/python -m pytest "${@:2}"
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Paste your Sarvam key into .env. Until then, only the free parts work."
fi

port=${1:-8000}
if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
  echo "Port $port is already in use. Rebound may be running: open http://localhost:$port"
  echo "Or use another port: ./run.sh $((port + 1))"
  exit 1
fi

echo "Rebound: http://localhost:$port (press Ctrl+C to stop)"
exec .venv/bin/python -m uvicorn app:app --reload --port "$port"
