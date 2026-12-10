#!/usr/bin/env sh
# Download the local models once into the "ollama" volume (about 3.4 GB + 6.1 GB + 8.1 GB).
# Model tags must match worker/models.yaml.
set -eu
cd "$(dirname "$0")"
for m in qwen3.5:4b qwen3-vl:8b-instruct gemma3:12b; do
  echo "pulling $m"
  docker compose exec -T ollama ollama pull "$m"
done
docker compose exec -T ollama ollama list
