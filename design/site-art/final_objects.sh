#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
HUD="$(cd ../.. && pwd)/docs/media/hud-waiter-guest.png"
venv/bin/python objects.py rod 1900 64 "$PWD/out/F_rod"
venv/bin/python objects.py glasses 1800 96 "$PWD/out/F_glasses" "$HUD"
venv/bin/python objects.py dish 560 72 "$PWD/out/F_dish"
venv/bin/python objects.py plate 1300 72 "$PWD/out/F_plate"
echo DONE
