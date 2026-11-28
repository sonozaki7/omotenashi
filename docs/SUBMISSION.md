# DoraHacks BUIDL form: paste-ready (second submission)

The team's first submission is Pinpoint. The rules allow up to two projects per team. Deadline: **Nov 29 23:59 Dubai = Nov 30 04:59 JST**.

## Project name

Omotenashi

## Tagline

Every guest, every course, every allergy. Heads up.

(Alternative: *Hospitality, heads-up, on Even G2.*)

## Short description (under 300 words)

Great service runs on details nobody writes down: seat 2 is left-handed, seat 3 can't have shellfish, the regular in seat 1 loved the nodoguro last time. They live in the head of the most experienced person in the room, and new staff learn them during live service, where mistakes reach guests.

Omotenashi (Japanese for wholehearted hospitality) puts those details on Even G2. An omakase chef sees eight seats and, with the R1 ring, opens a course card (origin, season, prep, how to serve, the line to say to guests, the swaps for each seat) or a guest card (less rice, light wasabi, left-handed, anniversary, allergies). A course that clashes with a severe allergy takes the whole display, with the alternative the menu lists, for the kitchen to verify. A diner server gets table tiles, the steps of service and dish cards.

It doubles as training. Practice runs a whole scripted service on the glasses or in the browser, and Coach adds what to do next, what to say and why, plus a glossary and phrases.

Voice does two things only: notes ("note seat 3 prefers less rice") and messages to the team ("tell the back two more uni for seat 5"; "housekeeping, room 412 needs towels"). With a configured bot, every team is a Telegram group, and Seen receipts and replies come back to the glasses; the public demo runs on Practice data with simulated replies. At the end of the night, one tap sends the manager a handover that Claude may shorten but never add to. Everything else the mic hears is ignored and never stored.

The menu and allergen matrix can live in Notion, and bookings in Google Calendar. Built and tested in Even's official simulator. Open source (MIT).

## Tracks

- **Main:** Messaging & News (every team is a Telegram group: bot, inline buttons, receipts, replies, webhook or polling)
- **Second:** AI Assistants & Work (Claude shift handover, Notion menu matrix, Google Calendar bookings)
- **Special prize:** Best Telegram integration

## Links

| | |
|---|---|
| Repository | https://github.com/sonozaki7/omotenashi |
| Website and simulator | https://omotenashi.qolso.com |
| Demo video | https://omotenashi.qolso.com/media/omotenashi-demo.mp4 (also attached to the release) |
| App package | `omotenashi.ehpk` on the [latest release](https://github.com/sonozaki7/omotenashi/releases/latest) |
| Glasses app QR | https://omotenashi.qolso.com/#g2 (opens https://omotenashi.qolso.com/app/) |

The judge demo runs locally in the browser with fictional Practice data. It needs no account, room code or cloud API. Telegram replies in the demo are simulated. A real venue connection requires the separate cloud setup described in [deploy/README.md](../deploy/README.md); its public HTTPS route and live Telegram verification are still pending.

## How to test (judges)

1. Open https://omotenashi.qolso.com. The simulator at the top is the real glasses app on a Practice service at an omakase counter (Sushi Kaito).
2. The first screen is the safety check: the next course, Hokkaido scallop, clashes with seat 3's severe shellfish allergy, and the menu lists kanpachi as the alternative (in a real service the kitchen verifies it). Press **Tap** to record the swap.
3. Press **Tap** again to open the course card (origin, prep, how to serve, the line to say). Use the arrows to browse all 14 courses and **Back** to return; open a guest from the list for their card. With the display focused, ↑/↓, Enter and Esc work too.
4. Under "Try a note or team message", pick **note seat 3 prefers less rice**, then **tell the back two more uni for seat 5**. Each shows for three seconds (**Cancel** stops it); then open Messages to see sent, seen and the kitchen's reply. On the website these are simulated: nothing is sent to Telegram. In Chrome or Safari, **Use my mic** lets you say them.
5. Press **Coach** for serving tips and open the Coach cards (steps of service, glossary, phrases). Switch to **Diner** for the floor.
6. Watch the two-minute film in the Demo section. On G2: scan the QR at https://omotenashi.qolso.com/#g2 in the Even app (Even Hub, developer, Scan QR).

## Feature requests (optional, up to 5)

1. A documented always-on mic mode with a low-power voice-activity detector on the glasses, so only speech crosses Bluetooth.
2. Kana and kanji in the G2 system font, so Japanese menus and guest names can be shown as written.
3. Speaker identity (wearer or someone else) as a flag on audio frames.
4. A partial image update (dirty rectangle) for image containers, so one changed tile does not resend 288×144 pixels.
5. A haptic or LED cue on the R1 ring that an app can trigger for interrupts (a severe allergy).

## Before submitting (owner checklist)

- [x] Public website: correct DNS, valid GitHub certificate and **Enforce HTTPS** enabled.
- [x] Cloud prepared: DNS record and isolated container deployed; note/handover/transcription checked through server loopback. This is **not** public API verification.
- [ ] For a real team demo: finish the public API HTTPS setup in [deploy/README.md](../deploy/README.md). Automated certificate setup was blocked in the preparation environment.
- [ ] For a real team demo: create a dedicated Telegram bot and team groups, configure them privately, then verify a message, Seen acknowledgement and reply. No live bot was available during preparation.
- [ ] Even developer portal (optional): upload `omotenashi.ehpk` as a beta build so it survives a locked phone.
- [ ] Open every link above in a private window; the video plays without a login.
- [ ] Fill the DoraHacks form from this page and press **Submit** (not just Save).

The browser demo and film do not depend on the two real-team setup items. Keep the integration limits above in the submitted text; do not describe simulated receipts as proof of live Telegram delivery.
