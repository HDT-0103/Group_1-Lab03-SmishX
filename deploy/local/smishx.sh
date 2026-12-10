#!/usr/bin/env bash
# Run the SmishX backend on this computer and publish it through a tunnel.
#
#   deploy/local/smishx.sh up       start backend + tunnel, keep the Mac awake, print the public URL
#   deploy/local/smishx.sh url      print the public URL again
#   deploy/local/smishx.sh status   health, models and tunnel state
#   deploy/local/smishx.sh logs     backend logs (they never contain SMS text)
#   deploy/local/smishx.sh down     stop everything
#
# Needs: Docker Desktop running, worker/.env with SMISHX_BACKEND_TOKEN and model keys,
# and the Ollama app running if a local model is hosted.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
cd "$HERE"
[ -f .env ] && set -a && . ./.env && set +a
TUNNEL="${TUNNEL:-quick}"
export LOCAL_MODELS_HOSTED="${LOCAL_MODELS_HOSTED:-qwen3.5-4b}"
export GIT_COMMIT="$(git -C "$ROOT" rev-parse --short=12 HEAD 2>/dev/null || echo unknown)"
CAFF_PID_FILE="$HERE/.caffeinate.pid"
dc() { docker compose --profile "$TUNNEL" "$@"; }

token() { sed -n 's/^SMISHX_BACKEND_TOKEN=//p' "$ROOT/worker/.env" | head -1; }

public_url() {
  case "$TUNNEL" in
    quick) dc logs tunnel-quick 2>/dev/null | grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' | tail -1 || true ;;
    ngrok) echo "https://${NGROK_DOMAIN}" ;;
  esac
}

check_prereqs() {
  docker info >/dev/null 2>&1 || { echo "Docker is not running: open Docker Desktop first." >&2; exit 1; }
  [ -f "$ROOT/worker/.env" ] || { echo "worker/.env is missing (copy worker/config.example.env)." >&2; exit 1; }
  [ "$(token | wc -c)" -gt 32 ] || { echo "SMISHX_BACKEND_TOKEN in worker/.env is missing or too short." >&2; exit 1; }
  if [ "$TUNNEL" = ngrok ] && { [ -z "${NGROK_AUTHTOKEN:-}" ] || [ -z "${NGROK_DOMAIN:-}" ]; }; then
    echo "TUNNEL=ngrok needs NGROK_AUTHTOKEN and NGROK_DOMAIN in deploy/local/.env" >&2; exit 1
  fi
  if [ "$LOCAL_MODELS_HOSTED" != none ] && ! curl -sf -m 3 http://127.0.0.1:11434/api/version >/dev/null; then
    echo "Note: Ollama is not running, local models will show as unavailable (open the Ollama app)."
  fi
}

case "${1:-}" in
  up)
    check_prereqs
    dc up -d --build
    if command -v caffeinate >/dev/null && [ ! -s "$CAFF_PID_FILE" ]; then
      caffeinate -dims >/dev/null 2>&1 & echo $! > "$CAFF_PID_FILE"   # keep the Mac awake while serving (no inherited stdout)
    fi
    for _ in $(seq 1 60); do curl -sf -m 2 http://127.0.0.1:8099/v1/health >/dev/null && break; sleep 1; done
    url=""
    for _ in $(seq 1 30); do url="$(public_url)"; [ -n "$url" ] && break; sleep 1; done
    echo "Backend:   http://127.0.0.1:8099  ($(curl -s -m 3 http://127.0.0.1:8099/v1/health || echo 'not answering'))"
    echo "Public:    ${url:-'(tunnel URL not found yet: run  smishx.sh url)'}"
    echo "For Sơn:   SMISHX_BACKEND_URL=${url:-<public URL>}   (token: SMISHX_BACKEND_TOKEN in worker/.env, send privately)"
    ;;
  url) public_url ;;
  status)
    echo "health: $(curl -s -m 3 http://127.0.0.1:8099/v1/health || echo down)"
    curl -s -m 5 http://127.0.0.1:8099/v1/models -H "Authorization: Bearer $(token)" \
      | python3 -c 'import json,sys; [print("  %-24s %-13s %s" % (m["model_id"], m["status"], m["reason"] or "")) for m in json.load(sys.stdin)["models"]]' \
      2>/dev/null || true
    echo "public: $(public_url)"
    dc ps --format '  {{.Service}}: {{.Status}}'
    ;;
  logs) dc logs -f backend ;;
  down)
    dc down
    if [ -s "$CAFF_PID_FILE" ]; then kill "$(cat "$CAFF_PID_FILE")" 2>/dev/null || true; rm -f "$CAFF_PID_FILE"; fi
    ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
