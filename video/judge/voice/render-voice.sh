#!/bin/zsh
set -euo pipefail
cd "$(dirname "$0")"
PY=${KOKORO_PYTHON:-python3}
python3 prepare.py
OMP_NUM_THREADS=2 "$PY" kokoro_tts.py kokoro-job.json
OMP_NUM_THREADS=2 "$PY" kokoro_tts.py pronunciation-job.json
"$PY" finalize.py
