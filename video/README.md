# Omotenashi demo films

From the repository root:

```sh
npm run video
```

The command makes the full demo, teaser, poster, and narration subtitles in
`docs/media/`. It uses the installed glasses copy of Playwright/Vite if the
same pinned versions are not installed in `video/`. On a fresh checkout,
`npm ci --prefix video` installs the recorder tools separately.

The renderer uses Node 22.13+, macOS, Google Chrome, and Homebrew ffmpeg/ffprobe.
Optional overrides: `CHROME_PATH`, `FFMPEG`, `FFPROBE`. For the local
Kokoro-82M voice, the defaults point to the owner's Pinpoint film install.
Override `KOKORO_PYTHON`, `KOKORO_MODEL`, or `KOKORO_VOICES` to use another
install. If Kokoro is unavailable, the same build uses macOS Samantha.
The model and voices are never copied into this repository.

## Retargeting a scene

- Edit `src/scenes.ts` for order, copy, narration, minimum holds, and timed inputs.
  Input times are relative to their scene on a 250 ms grid. The teaser uses full
  scenes from that list, with the same audio and frames.
- `src/stage.ts` advances a fixed clock, moves the real ring cursor, and sends
  the scripted speech transcript through the app's own voice handler. It uses
  the shared floor engine for incoming events and displays exactly what that
  engine stored. There is no real microphone or Telegram connection in this film.
- The current story is fictional Harbor Table: Aya learns on her first shift, records a
  guest-reported preference, asks the kitchen an unresolved dietary question, and
  hands it over. See [demo data](../docs/DEMO-DATA.md) for source boundaries.
  The order send is an internal effect, not a real POS ticket.
- The browser stays headless and Vite chooses a free loopback port. Only changed
  frames are captured; ffmpeg holds them for the exact scripted times at 24 fps.
  Short on-screen captions call out what to watch for; the SRT transcribes
  narration for the full demo. The export checks frame bounds, real HUD screens,
  message transitions, cancellation, duration, resolution, codecs and file size.
