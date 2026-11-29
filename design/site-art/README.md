# Omotenashi website art: sources

These scripts made every file in `apps/site/media/art/`. The scripts are original work. No stock images or downloaded 3D models are used.

- Tools: Blender 5.0.1 as the `bpy` Python package (`pip install bpy==5.0.1 pillow`, Python 3.11, Apple GPU), `cwebp`, and Playwright with Chrome for the link preview card.
- Run everything from this folder. First run `mkdir -p tex out web`.
- `weave.py` makes the linen texture.
- `lettering.py <font> tex/letter_final.png` makes the おもてなし lettering mask. The font is Zen Antique (SIL Open Font License 1.1), from https://github.com/google/fonts/tree/main/ofl/zenantique. The font file isn't shipped on the site, only the rendered lettering. The mask used is saved here as `letter_final.png`; to reuse it, copy it to `tex/`.
- `final_noren.sh` runs `noren.py` for each cloth: a Blender cloth simulation pinned at the loops, then the render. `export2.py` crops and resizes each cloth.
- `final_objects.sh` runs `objects.py` for the rod, glasses, dish and plate. `export3.py` crops them. Both shell scripts expect a Python environment at `venv/` inside this source folder and now stop on render failures. The lens screen is the real app render `docs/media/hud-waiter-guest.png`.
- Last steps done outside these scripts: in the glasses image, alpha values above 0.5 were changed to `1 - (1 - a) * 0.22`, so the cloth doesn't show through the lenses. WebP settings were `-q 80` (cloths) or `-q 84` (objects), plus `-alpha_q 100 -m 6`.
- CSS draws the shadows on the website and the card. The shadow renders that `noren.py` and `objects.py` also save aren't used.
- `social-card.mjs` makes the 1200 x 630 link preview card. Paths resolve from the repository; set CHROME_PATH when needed.
- Keep the lettering above the glasses. It ends at 0.872 m on the cloth and the glasses start at 0.943 m. An earlier version hid the final し.

## Delivery note

The artwork and composition were finalized by Claude Opus 5.5 at Max effort. The delivery pass changed only path resolution and shell error handling, not the published image pixels. Scripts are retained for source transparency; complete image regeneration was not rerun during the release check. Blender is an optional art tool, not an application dependency. The prior `media/social.jpg` stays available for old shared links; the homepage uses `media/art/social-noren.jpg`.
