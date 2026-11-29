# Film QA — 0.4.1

- Low-resolution 960×540/15fps draft rendered before the 1920×1080/30fps master.
- Full-size introductory, Coach, note-preview, saved-card, reply and ending frames inspected for containment, readability and consistency. Final reply text inspected directly from the encoded MP4 at 23 seconds.
- One refinement pass fixed an unsupported arrow glyph and enlarged the real reply detail. Graphic arrows are now vector strokes, not missing font glyphs.
- Full FFmpeg decode passed; 39 seconds, H.264, yuv420p, 30 fps, 1920×1080. Silent: no audio track or sound-mix claim.
- Actual local headless Chrome playback completed all 39 seconds after a Play click, with seven sampled scene screenshots, zero page errors and zero dropped frames in sampled playback metrics. See playback-check.json. The shared T3 Preview local-media route failed (timeout / no native video); the permitted headless fallback was used, without foreground changes.
- No synthetic pointer was added. The raw preview recording’s pointer is outside the selected HUD crop; no arbitrary UI pixels were painted out. Idle navigation is cut; exact source cuts/crops and raw takes are preserved.
- The 2.4-second preview is followed by 6.6 seconds of the actual saved result; no failed action was replaced by a fabricated success screen.
- Original curtain/dish illustrations are presentation only. Actual display pixels remain green/black, as in the real app; the surrounding editorial palette is ivory/red-orange.
- Not a physical G2/R1, live microphone, staff trial, real restaurant or allergy-safety certification. The real reply is explicitly a historical owner-demo about a different dietary question.
- Subjective design quality is not a test result. No real-user usability or Safari/Firefox playback certification is claimed.

## Retired files and cleanup

The replaced green/narrated film implementation was removed: `video/scripts/kokoro_tts.py`, `video/src/scenes.ts`, `video/src/stage.ts`, `video/src/stage.css`, `video/stage.html` and `video/tsconfig.json`. Its old entry script was replaced, and the now-unused generated `video/node_modules` dependency tree was removed. Git history/release v0.3.0 preserve the historical film. No app/customer data was removed by this cleanup.

Temporary local review media, generated review HTML/screenshots and Python caches were removed from the repository delivery; raw takes and the numeric playback report remain. The unused intermediate `telegram-reply.mp4` was removed; the exact original historical clip and final display crop remain. The temporary Stripe subscriptions were canceled and disposable customers deleted.
