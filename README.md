# Omotenashi

**Every guest, every course, every allergy. Heads up. On Even G2.**

*Omotenashi* (おもてなし) is Japanese for wholehearted hospitality: anticipating what a guest needs before they ask. This app gives that to the people who host. An omakase chef with rice on their hands, a diner server running eight tables, a hotel team, and everyone learning those jobs see the next thing that needs them, the details that make a guest feel known, and the words to say. They catch a severe allergy before the plate leaves the counter, and they reach the team by voice without pulling out a phone.

![The course card on Even G2: origin, prep, how to serve and the line to say to guests](docs/media/hud-counter-course.png)

| | |
|---|---|
| **Website and simulator** | https://omotenashi.qolso.com |
| **Demo video** (2 min) | https://omotenashi.qolso.com/media/omotenashi-demo.mp4 |
| **Install on G2** | QR at https://omotenashi.qolso.com/#g2 (opens `/app/`), or sideload `omotenashi.ehpk` from the [latest release](https://github.com/sonozaki7/omotenashi/releases/latest) |
| **Cloud** | Server deployed and tested internally; public HTTPS and live Telegram setup still pending. The website and G2 Practice mode do not need it. [Setup and limits](deploy/README.md) |
| **Tracks** | Messaging & News (main: every team is a Telegram group) · AI Assistants & Work (Claude handover, Notion menu, Google Calendar bookings) · Best Telegram integration |

## The problem

- **Great service runs on details nobody writes down.** Seat 2 is left-handed. Seat 3 cannot have shellfish. The regular in seat 1 loved the nodoguro last time. These live in the head of the most experienced person in the room.
- **New staff learn during live service.** The menu, the steps of service and the words to say take weeks to learn, and mistakes reach guests. Allergies are the costly miss.
- **Hands are full, and a screen is the opposite of hospitality.** Plates, a knife, rice. Asking the kitchen or housekeeping for something means walking over or pulling out a phone, and the guest should get your eyes.

## What it does

| | On the glasses | How |
|---|---|---|
| **The counter at a glance** | Eight seats: who is still eating, severe allergies as filled tiles, regulars and celebrations, the course now and next with every swap. | Scroll with the ring. |
| **Course cards** | Each of the 14 courses: name and romaji, origin, season, prep, how to serve, the line to say to guests, allergens, the swaps for each seat, and how long the course has been out. | Tap; scroll to browse the whole menu. |
| **Guest cards** | Preferences (less rice, light wasabi, left-handed, sake), visits and favorites, allergies, notes, pace. | Tap a seat. |
| **Allergy interrupt** | A course or ticket that clashes with a seat's severe allergy takes the whole display, with the alternative the menu lists for that allergen. | Tap records the swap and tells the kitchen, who verify it. |
| **The diner floor** | Eight table tiles, the steps of service with the next one lit, dish cards with allergens and pairings. | Scroll and tap. |
| **Team messages** | Back kitchen, bar, manager; in a hotel, front desk, housekeeping, concierge, maintenance. Delivery (sent, seen) and replies come back. | Say "tell the back two more uni for seat 5", or tap a quick reply. |
| **Notes and handover** | Notes on a seat, a table or the shift. One tap sends the manager a handover. | Say "note seat 3 prefers less rice". |
| **Coach and Practice** | Tips on every screen, and cards for steps of service, etiquette, a glossary and phrases. Practice runs a whole service on its own. | Settings. |

### Built for training

Hospitality teams change often, and the person who knows the menu best is busy serving it. Omotenashi turns that knowledge into something a new hire can carry:

- **Practice** runs a scripted service on the glasses or in the browser: a Friday rush at Rosie's Diner, or a 14-course seating at Sushi Kaito. Tickets, allergy clashes, guest requests and team messages arrive on their own, and messages you send are answered.
- **Coach** adds one line to each screen: what to do next, what to say, and why. Its cards hold the steps of service, counter etiquette, a glossary (shari, nikiri, aburi, kobujime…) and phrases with pronunciation (irasshaimase, omatase shimashita). Turn it off once you know it.

### Voice, only for notes and team messages

The glasses act on two kinds of sentences: a note and a message to a team. Everything else is ignored, never shown and never stored. Each voice action shows for three seconds first, "cancel" wins, and "undo" takes it back. Moving around the app stays on the ring. Details, privacy and the hardware unknowns are in [docs/voice.md](docs/voice.md).

### A display an ordinary person reads at a glance

The rule from Pinpoint, applied to restaurants: **chrome is icons and numbers, content is words.** One icon set covers ten allergens, table states, guest tags, team channels, delivery receipts and ring gestures. It is used on the glasses, the phone page and the website ([shared/icons.ts](shared/icons.ts)). A severe allergen is a filled tile with the icon cut out, the strongest mark a monochrome display can make. What needs you is brightest. With "Words only" on, or a host that refuses an image, every screen still says everything in text.

| Counter | Guest card | Allergy | Team message |
|---|---|---|---|
| ![counter](docs/media/hud-counter-now.png) | ![guest](docs/media/hud-counter-guest.png) | ![allergy](docs/media/hud-counter-allergy.png) | ![message](docs/media/hud-message-confirm.png) |
| **Messages** | **Coach** | **Diner table** | **Dish card** |
| ![messages](docs/media/hud-messages.png) | ![coach](docs/media/hud-coach-steps.png) | ![table](docs/media/hud-floor-table.png) | ![dish](docs/media/hud-floor-dish.png) |

The same build in Even's official simulator, with its own G2 font and image handling (the allergen tile is an image container):

| Allergy (first screen) | Counter after the swap | Course card | Guest card |
|---|---|---|---|
| ![allergy in the official simulator](docs/media/sim-official-allergy.png) | ![counter in the official simulator](docs/media/sim-official-counter.png) | ![course card in the official simulator](docs/media/sim-official-course.png) | ![guest card in the official simulator](docs/media/sim-official-guest.png) |

## Integrations

| Integration | What Omotenashi does | Status |
|---|---|---|
| **Telegram** (Bot API) | Every team is a Telegram group: the back kitchen, the bar, the manager, or a hotel's front desk and housekeeping. Messages from the glasses post with **Seen** and **On it** buttons; delivery and replies come back to the glasses. The kitchen also gets tickets, swaps and 86s, and can answer "86 uni" or tap **Up T4**. Webhook (secret checked) or long polling. | Built and tested with a mocked Bot API. Needs a bot token and one group per team; the website and the film use Practice with simulated replies. |
| **Claude** (`claude-opus-5-5`) | Shortens the shift handover for the manager. The handover is built by rules from the floor; Claude may only keep phrases from it (every line must appear in the original, and no new numbers), otherwise the original is sent. | Built and tested with a stub client. |
| **Notion** | The menu and allergen matrix: one row per dish (allergens, listed alternatives, the line to say, course order, 86). Re-read every 5 minutes. | Built and tested with a recorded row shape. |
| **Google Calendar** | Tonight's bookings with their notes ("tree nut, severe, seat 1", "anniversary"). They appear 10 minutes before arrival and carry onto the seats. | Built and tested with a recorded event shape; `calendar.readonly`. |
| **Whisper** (whisper.cpp, base.en) | Speech to text on Omotenashi Cloud. Audio is deleted as soon as it is transcribed. | Carried over from Pinpoint Cloud, where it ran in production. |

## Architecture

```
 Even G2 + R1 ── display / ring / mic ──► Even app (phone WebView): apps/glasses
                                            │  the same state machine and screen builder run the
                                            │  website simulator (apps/web) and the demo film (video/)
                                            ▼ HTTPS, X-Omotenashi-Device / -Room
                             ┌───────────────────────────────────┐
                             │         Omotenashi Cloud          │ apps/server
                             │  rooms (memory only) · Whisper ·  │
                             │  shared/engine.ts · handover      │
                             └──┬──────────┬──────────┬──────────┘
                                ▼          ▼          ▼
                     Telegram groups    Notion    Google Calendar        (+ Claude for the handover)
                     kitchen, manager,  menu      bookings
                     housekeeping, …
```

- **One engine everywhere.** `shared/engine.ts` is the restaurant as a pure state machine. Alerts are derived from the floor, never stored, so they cannot drift. The glasses, the website, the server and the demo film all run it.
- **Works with no network.** Without a room code, the glasses run Practice on the device. With a room code, a team shares one floor and its Telegram groups.
- **Reused from Pinpoint** (the owner's first entry in this hackathon): the Even Hub bridge with serial writes, exit-dialog repaint and image fallback; ring and event decoding; G2 glyph metrics; the voice gate and recorder; PNG and icon tooling; the Whisper service; the Docker, deploy and GitHub Pages setup; the narration voice of the film.

## Run and test

Node.js 22.13 or newer.

```sh
npm run setup        # install the three apps
npm run check        # glasses tests + server tests, typecheck, site + /app/ build
npm run dev:glasses  # http://127.0.0.1:4173 : the phone page with the glasses mirror (keyboard works)
npm run dev:web      # http://127.0.0.1:4391 : the website and simulator
npm run dev:server   # http://127.0.0.1:8790 : Omotenashi Cloud (Practice rooms; connectors from apps/server/.env)
npm run pack         # apps/glasses/omotenashi.ehpk
npm run video        # docs/media/omotenashi-demo.mp4, teaser, poster and subtitles
npm --prefix apps/glasses run shots   # every screen to docs/media/hud-*.png
```

Official simulator: `npm --prefix apps/glasses run simulator -- http://127.0.0.1:4173/ --automation-port 9899`. Telegram setup and deployment: [deploy/README.md](deploy/README.md).

## Business model

| | |
|---|---|
| **Free** | Practice and Coach on G2 and the website. |
| **Omotenashi for a venue, about $29 per location a month + $9 per wearer** | Team room, Telegram groups, Notion menu, Calendar bookings, cloud speech to text, handovers. |
| **Groups and hotels** | Several locations or departments, one menu matrix, one allergen policy, one training track. A plan, not built. |

Who pays: owner-operators of small, high-touch restaurants (omakase counters, chef's tables, busy independent diners) and hotel operations managers, for whom one allergy incident, one forgotten regular or a slow onboarding costs more than a year of the subscription. No billing is implemented.

## Honest notes

- Built and tested in Even's official simulator (captures above); no G2 hardware was available. **The open mic is not verified on hardware**: battery, Bluetooth audio and accuracy in a loud room are unknown, and push-to-talk is the fallback ([docs/voice.md](docs/voice.md)).
- Practice data is fictional (Sushi Kaito, Rosie's Diner). The connectors are tested against mocked and recorded API shapes.
- The demo film is the real app code on a fixed clock with scripted speech and team replies; it shows no live microphone or Telegram connection.
- Omotenashi is an aid, not an allergen-safety system. The kitchen's own process stays the source of truth.

MIT. See [LICENSE](LICENSE). Not affiliated with Even Realities, Telegram, Notion, Google or Anthropic.
