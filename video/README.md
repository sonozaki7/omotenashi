# Omotenashi cinematic film (0.4.1)

The main film is a **39-second, silent, 1920×1080/30fps H.264 MP4**. Its warm white and red-orange editorial styling matches the website. No paid editor, stock, cloud render, music or voice API is required.

## Re-render

Install Python 3.11+, FFmpeg and the pinned Pillow dependency in a private virtual environment:

```sh
python3 -m venv /tmp/omotenashi-film-venv
/tmp/omotenashi-film-venv/bin/pip install -r video/cinematic/requirements.txt
OMOTENASHI_FILM_PYTHON=/tmp/omotenashi-film-venv/bin/python npm run video
```

Or run the editable manifest directly:

```sh
python video/cinematic/render_demo.py video/cinematic/project.json --output /tmp/omotenashi-film.mp4 --check
python video/cinematic/render_demo.py video/cinematic/project.json --output /tmp/omotenashi-film.mp4
```

`npm run video` replaces the main film and exports its matching poster, descriptive captions and 20-second teaser. The previous green, narrated renderer was retired; the old film/source remain in Git history and release v0.3.0, not as the current main film.

## Edit and evidence

- [Creative brief](cinematic/creative-brief.md), [shot manifest](cinematic/project.json), [custom compositor](cinematic/brand_compositor.py).
- [Provenance](cinematic/provenance.json), [QA](cinematic/QA.md), [raw captures](cinematic/raw/).
- Real browser Practice footage shows Coach, a typed guest-note preview, its saved result and an omakase counter. Harbor Table, Sushi Kaito and guests are fictional.
- The kitchen reply is a cropped **earlier actual owner-demo** clip from 0.3.0, about a separate dietary question. The owner acts as kitchen. It is not a restaurant deployment or physical G2 recording.
- No narration or soundtrack; subtitles are descriptions, not a transcript of spoken narration.
- Original procedural graphics and website art sources are in [cinematic](cinematic/) and [site-art](../design/site-art/). Inter and Instrument Serif font licenses are bundled with the converted font assets.
