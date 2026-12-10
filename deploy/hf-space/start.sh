#!/bin/sh
# Entry point of the Space. Starts Ollama (only in the Qwen variant), downloads the local
# model in the background, then runs the API on port 7860 (the port a Space must listen on).
set -eu
export GIT_COMMIT="${GIT_COMMIT:-$(cat COMMIT 2>/dev/null || echo unknown)}"

if command -v ollama >/dev/null 2>&1; then
  # Ollama logs only request paths; send them nowhere anyway (no SMS content may reach logs).
  ollama serve >/dev/null 2>&1 &
  (
    i=0
    until ollama list >/dev/null 2>&1; do i=$((i + 1)); [ "$i" -gt 60 ] && exit 0; sleep 1; done
    for m in ${OLLAMA_PULL_MODELS:-}; do
      echo "[start] downloading local model $m ..."
      if ollama pull "$m" >/dev/null 2>&1; then echo "[start] model $m ready"; else echo "[start] download of $m failed"; fi
    done
  ) &
fi

exec python -m uvicorn worker.server:create_app --factory --host 0.0.0.0 --port 7860 \
     --no-access-log --log-level warning
