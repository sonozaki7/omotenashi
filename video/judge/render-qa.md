# Omotenashi judge film — render QA

## Delivered local master

- `render-output/omotenashi-judge.mp4`
- Exact 174.000000 seconds; 5,220 frames; 1920×1080; 30 fps.
- H.264 video, AAC mono narration at 48 kHz / 192 kbps.
- Rendered with the parent's `voice/narration-master.wav`; no music or paid media calls.
- Entire exported video/audio decoded by FFmpeg without errors.
- Audio meter: mean −15.8 dBFS, peak −1.0 dBFS. This is measured output, not a listening review.
- 9,034,227 bytes (about 8.6 MiB).

## Visual checks performed

A 960×540 / 15 fps draft was completed first and fully decoded. Signup, source entry and official-reader draft frames were inspected. The first refinement split the live save into a close view of the button followed by the actual Saved banner, rather than cropping the banner away. The final requested refinement adds a plain explanation to the opening: “Waiter training, guest notes, and kitchen follow-up—on G2.” Only the intro scene was re-encoded; all other scene clips and narration were reused. The refined final master was fully decoded again and the updated intro was visually inspected.

Fifteen representative full-master frames were then extracted, covering intro, masked-password signup, account-created result, source input/export, helper diagram, imported text, save action, Saved banner, persisted saved item after reload, official reader, Practice, earlier Telegram reply, omakase example and final call to action. These were visually inspected. No missing font glyphs, off-canvas captions or secret disclosure were observed in those frames. Real UI text remains genuine; original green SDK framebuffer colors are preserved. Original noren and dish illustrations, Instrument Serif and Inter are retained.

Evidence: `processed/master-contact.jpg`; individual `processed/frame-*.png`; `render-output/probe.json`; `render-output/audio-check.log`.

Parent still owns full motion playback/listening, final publication and release integration. A contact sheet is not a substitute for playback/listening; no claim of physical-glasses verification is made.

## Timeline and truthful source treatment

- 0–12: original brand artwork; fictional Harbor Table, real account/cloud/assistant statement.
- 12–34: actual public Free-account creation; password masked and recovery-secret field hidden by capture operator before recording.
- 34–52: actual source entry (first 14s) and export (last 4s); explicit editorial cut removes waiting.
- 52–70: original explanatory diagram, explicitly labeled recorded local result / manual computer workflow. Lesson titles match `harbor-curriculum.json`; no fake terminal/app UI.
- 70–92: actual import/review (0–10s source), actual save click (32–36s source), actual Saved state (36–44s source).
- 92–100: actual public reload and persisted saved title on same account.
- 100–112: actual official Even G2 simulator 0.9.5 SDK framebuffer; no physical-device claim. Plain one-sentence comparison to Even AI is visibly shown.
- 112–133: actual browser Practice, source 23–44s. Typed note preview, automatic save and guest-card result; fictional Dana.
- 133–153: separate earlier real Telegram owner-demo, source 22–42s. Explicitly not a new Practice request; request delivered before recording; acknowledgement is not dietary clearance.
- 153–162: actual browser Practice omakase example, source 16–25s. Fictional Sushi Kaito, not a staff trial.
- 162–174: original brand artwork and live product URL; Free account and no-account Practice choices.

Actual product capture occupies 132 seconds (76%); original brand/context/actual-result graphics occupy 42 seconds.

## Editable and portable source

All manifest asset/media/narration paths are relative to the manifest directory. The raw takes are not modified. The render requires local FFmpeg, Python/Pillow and the included licensed fonts/assets.

```sh
PY="$HOME/.local/share/t3-demo-tools/venv/bin/python"
PYTHONDONTWRITEBYTECODE=1 "$PY" render_demo.py project.json --output render-output/omotenashi-judge.mp4 --check
PYTHONDONTWRITEBYTECODE=1 "$PY" render_demo.py project.json --output render-output/omotenashi-judge.mp4 --overwrite
```

`render_demo.py` performs media-duration validation, draws static original brand layers, composites real moving footage with FFmpeg, concatenates exact scene lengths, adds narration, fully decodes the result, then publishes the output atomically. Two local encoders are bounded to two threads each.

No commits, push, deployment, external upload, browser/native UI operation or production changes were performed by this render task. Generated Python bytecode was removed after syntax checking; no source or owner data was deleted.

## Parent release checks

Full 174-second local Chrome playback completed with ten scene samples, zero page errors and zero dropped frames in the sampled metrics. That playback began before the final intro-only text refinement; every other scene and narration were unchanged. The final refined intro was inspected full-size and the refined file decoded completely again. Source audio was checked by local Whisper; no human-listening certification is claimed.

The parent verified the public account’s saved title after reload, signed into that same account inside the official simulator, opened its saved item and observed actual SDK pages and page gestures. The raw RGBA framebuffer uses green RGB plus transparent alpha; the viewer properly composites onto black. No app pixels were repainted to invent a success result.

The disposable demo account and content were deleted after filming. Only task-owned simulator/Vite/viewer listeners were stopped, and the temporary credential transfer key/login file and app wrapper were deleted. Pinpoint was not edited or restarted. Temporary repeated ASR-input audio and ignored synthesis logs were removed from the delivered source; original voice clips, master, captions and QA reports remain.
