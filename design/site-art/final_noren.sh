#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
for p in left mid right; do
  if [ "$p" = right ]; then
    venv/bin/python noren.py "$p" 1200 80 "$PWD/out/F_$p" "$PWD/tex/letter_final.png"
  else
    venv/bin/python noren.py "$p" 1200 80 "$PWD/out/F_$p"
  fi
done
echo DONE
