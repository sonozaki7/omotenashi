# Omotenashi

**Every guest, every table, every allergy. Heads up. On Even G2.**

*Omotenashi* (おもてなし) is Japanese for wholehearted hospitality: anticipating what a guest needs before they ask. This app gives that to the people who host. A diner server running eight tables and an omakase chef with rice on their hands both see the next thing that needs them, catch a severe allergy before the plate leaves the pass, and do it **hands-free**: the glasses listen for staff phrases, and the R1 ring is optional.

![Omotenashi in Even's official simulator: a severe shellfish allergy at table 4, seat 2](docs/media/sim-official-allergy.png)

*Even's official simulator (0.9.5) running the real app: a ticket for clam chowder reached table 4, seat 2, where the guest has a severe shellfish allergy.*

| | |
|---|---|
| **Website and simulator** | https://omotenashi.qolso.com |
| **Install on G2** | QR at https://omotenashi.qolso.com/#g2 (opens `/app/`), or sideload `apps/glasses/omotenashi.ehpk` |
| **Cloud** | https://omotenashi-api.qolso.com (shared floors, kitchen Telegram, Whisper) |
| **Tracks** | Messaging & News (main: Telegram is the kitchen channel) · AI Assistants & Work (Notion menu, Google Calendar bookings, Claude) · Best Telegram integration |

## The problem

Front-of-house work is a hundred small promises held in your head at once: seat 2 can't have shellfish, table 6 asked for the check, the Parks arrive in ten minutes with a tree-nut allergy, seat 6 is still on the last course. The tools for it are a POS terminal across the room, a handheld you must look down at, and shouting through the pass.

- **Allergies are the costly miss.** The order is taken right, then a runner, a substitute or a re-fire loses it between the floor and the kitchen.
- **Your hands are full.** Plates, a coffee pot, a knife and rice. A phone or a ring tap is one more thing to put down.
- **Looking at a screen is the opposite of hospitality.** The guest should get your eyes.

## What it does

| | What you see | How you act |
|---|---|---|
| **The floor at a glance** | Eight table tiles (state, seat timer, severe-allergy tiles, food up, requests, birthdays) and one list of what needs you, oldest first. | Say **"yes"** to do the top item, or tap. |
| **Allergy interrupt** | A ticket that clashes with a seat's severe allergy takes the whole screen: a big filled allergen tile, the dish, and the menu's own safe swap. | **"yes"** swaps the dish and posts it, bold, to the kitchen's Telegram group. |
| **Omakase counter** | Eight seats: who is still eating, who can't have what, regulars, celebrations. The course now (with the line the chef says to guests) and the course next, with every swap. | **"seat 3 done"**, or just call the course: **"Next, Hokkaido scallop with sudachi"** advances it. |
| **Guests' words** | A guest says "I'm allergic to sesame, actually." It appears as a suggestion for the seat you are on. | Saved only on your **"yes"**; it expires otherwise. |
| **Menu answers** | "Does the chowder have dairy?" shows all ten allergens with the ones in the dish lit, plus the safe swap. | Nothing to do. |
| **Kitchen replies** | The pass taps **Up T4** in Telegram or types "86 uni"; every server's glasses update. | |

Every spoken action shows for three seconds first, so "cancel" always wins, and "undo" reverses the last change.

### Hands-free, and how it stays private

The G2 mic stays open (the hosts confirmed the PCM stream can run as long as an app needs). Speech is cut into utterances, transcribed, and routed into five lanes. Four act, one drops:

1. **Controls**: "yes", "cancel", "back", "undo", "skip". The ring, spoken.
2. **Staff phrases**: they start with a table, a seat, 86, fire or "next course". Anything else needs the wake word "Omo, …".
3. **Menu questions** from anyone, answered from the allergen matrix.
4. **What guests say** about allergies and diets, or the chef calling the next course: shown as a suggestion.
5. **Everything else** (small talk, the game, "pass the soy sauce") is dropped on the spot and never stored.

Details, limits and the hardware unknowns: [docs/hands-free.md](docs/hands-free.md).

### A display an ordinary person reads at a glance

The rule from Pinpoint, applied to restaurants: **chrome is icons and numbers, content is words.** Ten allergen pictograms, seven table states, eight guest tags, the request kinds and the ring gestures form one icon set used on the glasses, the phone page and the website ([shared/icons.ts](shared/icons.ts)). A severe allergen is a filled tile with the icon cut out: the strongest mark a monochrome micro-LED can make. What needs you is brightest. With "Words only" (or a host that refuses an image) every screen still says everything in text.

| Diner floor | Table 4 | Menu answer | Omakase counter |
|---|---|---|---|
| ![floor](docs/media/hud-floor-now.png) | ![table](docs/media/hud-floor-table.png) | ![answer](docs/media/hud-floor-answer.png) | ![counter](docs/media/hud-counter-now.png) |

## Integrations

| Integration | What Omotenashi does | Status |
|---|---|---|
| **Telegram** (Bot API) | The kitchen's group gets each ticket, fire, swap, 86 and course change, with inline buttons (**Up T4**, **Seen**). Replies and button presses (webhook, secret-token checked) land on the floor. | Built and tested with a mocked Bot API; dry-run logs the same messages without a token. Needs a real bot + group for the demo. |
| **Notion** | The menu and allergen matrix: one row per dish (allergens, safe swaps, the chef's line, course order, 86). Re-read every 5 minutes. | Built, tested with a recorded row shape. Needs a real database. |
| **Google Calendar** | Tonight's bookings with their notes ("tree nut, severe, seat 1", "anniversary", "table: 5"). They appear 10 minutes before arrival and carry onto the seats when seated. | Built, tested with a recorded event shape; `calendar.readonly`. |
| **Claude** (`claude-opus-5-5`, low effort) | Places a push-to-talk sentence the rules can't, as one JSON action; `validateAction` drops anything naming a table, dish or allergen that isn't real. Server-side refusal fallback enabled. Never sees room small talk. | Built, tested with a stub client. |
| **Whisper** (whisper.cpp, base.en) | Speech to text on Omotenashi Cloud. Audio is written to a temp file and deleted in `finally`. | Carried over from Pinpoint Cloud, where it ran in production. |

## Architecture

```
 Even G2 + R1 ── display / ring / open mic ──► Even app (phone WebView): apps/glasses
                                                 │  same state machine + screen builder run in the
                                                 │  website simulator (apps/web)
                                                 ▼ HTTPS, X-Omotenashi-Device / -Room
                                  ┌──────────────────────────────┐
                                  │      Omotenashi Cloud        │ apps/server
                                  │  rooms (memory only) ·       │
                                  │  shared/engine.ts · Whisper  │
                                  └──┬─────────┬─────────┬───────┘
                                     ▼         ▼         ▼
                                 Telegram   Notion   Google Calendar   (+ Claude for odd sentences)
                                 kitchen    menu     bookings
```

- **One engine everywhere.** `shared/engine.ts` is the restaurant as a pure state machine; alerts are derived from the floor, never stored, so they can't drift. The glasses, the website and the server all run it.
- **Works with no network.** Unpaired, the glasses run a private sample service on the device (a scripted Friday rush or an omakase seating). With a room code, a team shares one floor.
- **What is reused from Pinpoint** (the owner's first entry in this hackathon): the Even Hub bridge with serial writes, exit-dialog repaint and image fallback; ring/event decoding; G2 glyph metrics; the voice gate and recorder; PNG/icon tooling; the Whisper service; the Docker, deploy and GitHub Pages setup.

## Run and test

Node.js 22.13 or newer.

```sh
npm run setup        # install the three apps
npm run check        # 35 glasses tests + 7 server tests, both typechecks, site + /app/ build
npm run dev:glasses  # http://127.0.0.1:4173 : the phone page with the glasses mirror (keyboard works)
npm run dev:web      # http://127.0.0.1:4391 : the website and simulator
npm run dev:server   # http://127.0.0.1:8790 : Omotenashi Cloud (sample floors; connectors from apps/server/.env)
npm run pack         # apps/glasses/omotenashi.ehpk
npm --prefix apps/glasses run shots   # every screen to docs/media/hud-*.png
```

Official simulator: `npm --prefix apps/glasses run simulator -- http://127.0.0.1:4173/ --automation-port 9899`.

## Business model

| | |
|---|---|
| **Free** | The sample service on G2 and the website. |
| **Omotenashi for a restaurant, about $29 per location a month + $9 per wearer** | Shared floor, Telegram kitchen channel, Notion menu, Calendar bookings, cloud speech-to-text. |
| **Groups** | Several locations, one menu matrix and allergen policy. A plan, not built. |

Who pays: owner-operators of small, high-touch restaurants (omakase counters, chef's tables, busy independent diners) for whom one allergy incident or one forgotten regular costs more than a year of the subscription. No billing is implemented.

## Honest notes

- Built and tested in Even's official simulator (0.9.5); no G2 hardware was available. Image containers, the ring flow and the allergy interrupt are verified there. **The always-open mic is not verified on hardware**: battery, Bluetooth audio bandwidth and accuracy in a loud dining room are unknown. Push-to-talk (hold) is the fallback; see [docs/hands-free.md](docs/hands-free.md).
- The sample data is fictional. The connectors are built and unit-tested against recorded API shapes; a live Telegram bot, Notion database and Google Calendar have not been connected yet ([docs/SUBMISSION.md](docs/SUBMISSION.md) lists the steps).
- Omotenashi is an aid, not an allergen-safety system. The kitchen's own process stays the source of truth.

MIT. See [LICENSE](LICENSE). Not affiliated with Even Realities, Telegram, Notion, Google or Anthropic.
