#!/usr/bin/env bash
# Kaggle allows 2 batch GPU sessions at once and does not queue extra pushes.
# Push each waiting part as soon as Kaggle accepts it (i.e. a GPU slot is free).
#   caffeinate -i bash kaggle/push_when_free.sh 3 4
set -u
cd "$(dirname "$0")/.."
for n in "$@"; do
  until out=$(kaggle kernels push -p "kaggle/build/part$n" 2>&1) && ! grep -qi "error" <<<"$out"; do
    sleep 120
  done
  echo "$(date '+%F %T') pushed part$n: $out"
done
