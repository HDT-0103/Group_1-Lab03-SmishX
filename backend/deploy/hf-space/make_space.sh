#!/usr/bin/env sh
# Assemble the files of the Hugging Face Space repository.
#
#   deploy/hf-space/make_space.sh <space-repo-dir> [api|qwen]
#
# <space-repo-dir> is a clone of https://huggingface.co/spaces/<user>/<space> (it may be empty).
# The script replaces the Space's app files and leaves its .git alone. It copies only code:
# never worker/.env or any key (keys go in the Space settings, "Variables and secrets").
set -eu
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:?usage: make_space.sh <space-repo-dir> [api|qwen]}"
VARIANT="${2:-api}"
case "$VARIANT" in api|qwen) ;; *) echo "variant must be api or qwen" >&2; exit 2 ;; esac
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
[ "$OUT" = "$ROOT" ] && { echo "refusing to write into the project itself" >&2; exit 2; }

rm -rf "$OUT/worker" "$OUT/main.py" "$OUT/config.py" "$OUT/requirements.txt" "$OUT/Dockerfile" \
       "$OUT/start.sh" "$OUT/COMMIT" "$OUT/README.md"
mkdir -p "$OUT/worker"
cp "$ROOT/main.py" "$ROOT/config.py" "$ROOT/requirements.txt" "$OUT/"
for f in __init__.py api_v1.py detector.py jobs.py models.yaml netguard.py recorder.py registry.py \
         requirements.txt runner.py schema.py server.py settings.py views.py; do
  cp "$ROOT/worker/$f" "$OUT/worker/$f"
done
cp "$ROOT/deploy/hf-space/Dockerfile.$VARIANT" "$OUT/Dockerfile"
cp "$ROOT/deploy/hf-space/start.sh" "$OUT/start.sh"
cp "$ROOT/deploy/hf-space/SPACE_README.md" "$OUT/README.md"
(cd "$ROOT" && git rev-parse --short=12 HEAD 2>/dev/null || echo unknown) > "$OUT/COMMIT"
printf '.env\n*.env\n__pycache__/\n' > "$OUT/.gitignore"

if grep -rlE "jina_[0-9a-f]{20,}|AIza[0-9A-Za-z_-]{35}|gsk_[A-Za-z0-9]{20,}|github_pat_|sk-or-v1-|AQ\.[A-Za-z0-9_-]{30,}" \
     "$OUT" --exclude-dir=.git >/dev/null 2>&1; then
  echo "ERROR: something that looks like an API key was copied; not continuing" >&2; exit 1
fi
echo "Space files ($VARIANT) written to $OUT"
