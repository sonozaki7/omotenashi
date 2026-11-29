# Omotenashi films

## Main judge film — 2:54 with AI narration

`docs/media/omotenashi-demo.mp4` is the current 174-second, 1920×1080/30fps H.264/AAC film. It follows actual Free-account setup → live-demo menu source → actual local Claude output → import/review/save → reload → the same lesson in the official G2 simulator. Browser Practice and the separate earlier Telegram reply are honestly labelled. Venue/training content is fictional; execution is real.

```sh
python3 -m venv /tmp/omotenashi-film-venv
/tmp/omotenashi-film-venv/bin/pip install -r video/judge/requirements.txt
OMOTENASHI_FILM_PYTHON=/tmp/omotenashi-film-venv/bin/python npm run video
```

Requires local FFmpeg/ffprobe. No editing service, stock, voice API or account connection is invoked by rendering. The supplied WAV narration is included. Re-synthesizing changed narration is optional and needs your own local Kokoro installation; see [voice instructions](judge/voice/README.md) and configure `KOKORO_PYTHON`, `KOKORO_MODEL`, `KOKORO_VOICES` rather than copying credentials or models into Git.

Editable [timeline](judge/project.json), [graphics](judge/brand_compositor.py), [raw takes](judge/raw/), [workflow evidence](judge/workflow-evidence.json), [render QA](judge/render-qa.md), narration/captions and font licenses are included.

## Short marketing teaser — 39 seconds, silent

The approved white/red-orange short film is now `docs/media/omotenashi-teaser.mp4`. Its editable project remains [cinematic](cinematic/), still active rather than an unused archive:

```sh
npm --prefix video run build -- --teaser
```

The old green narrated 0.3.0 film remains only in its Git history/release. Do not mistake any browser/official-simulator demonstration for physical G2/R1 or real restaurant-staff testing.
