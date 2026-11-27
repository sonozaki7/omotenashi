# DoraHacks BUIDL form: paste-ready (second submission)

The team's first submission is Pinpoint. Rules allow up to two projects per team.

## Project name

Omotenashi

## Tagline

Every guest, every table, every allergy. Heads up.

(Alternative: *Hospitality, hands-free, on Even G2.*)

## Short description (under 300 words)

Front-of-house work is a hundred small promises held at once: seat 2 can't have shellfish, table 6 asked for the check, the Parks arrive in ten minutes with a tree-nut allergy, seat 6 is still on the last course. The tools are a POS across the room and a handheld you must look down at, and the costly miss is the allergy lost between the floor and the kitchen.

Omotenashi (Japanese for wholehearted hospitality) puts the floor on Even G2. A diner server sees eight table tiles and one list of what needs them, oldest first. An omakase chef sees eight seats: who is still eating, who can't have what, the course now and the swaps for the next one. When a ticket clashes with a seat's severe allergy, the whole display becomes one warning with the menu's safe swap; saying "yes" swaps it and posts it, bold, to the kitchen's Telegram group, where the pass answers with buttons.

It is hands-free. The mic stays open; staff phrases ("seat 3 done", "table 4 wants the check", "86 uni"), spoken controls ("yes", "cancel", "undo"), menu questions and the chef's own course call-outs act; what guests say about allergies becomes a suggestion that waits for a "yes"; everything else is dropped and never stored. The R1 ring still works for everything.

The menu and allergen matrix live in Notion, bookings in Google Calendar, and Claude places the odd sentence the rules can't, checked against the real floor. The display is icon-first: ten allergen pictograms, table states, guest tags, gestures; severe allergens are filled tiles.

It runs out of the box on a sample service, and a team shares one floor with a room code. Built and tested in Even's official simulator. Open source (MIT).

## Tracks

- **Main:** Messaging & News (Telegram is the kitchen channel: bot, group, inline buttons, webhook)
- **Second:** AI Assistants & Work (Notion menu matrix, Google Calendar bookings, Claude)
- **Special prize:** Best Telegram integration

## Links

- Repository: https://github.com/sonozaki7/omotenashi (TODO: create, see checklist)
- Website and simulator: https://omotenashi.qolso.com (TODO: DNS + Pages)
- App package: `apps/glasses/omotenashi.ehpk` (attach to a GitHub release)
- Demo video: TODO (script in [DEMO.md](DEMO.md))

## How to test (judges)

1. Open https://omotenashi.qolso.com. The simulator on the page is the real glasses app on a sample Friday rush. Within 20 seconds a clam chowder ticket hits table 4, seat 2 (severe shellfish): the allergy screen. Tap "yes".
2. Switch to **Omakase**. The scallop course is next and seat 3 can't have shellfish: say or tap "yes" to swap. Then "seat 6 done" and "Next we have Hokkaido scallop with sudachi".
3. Click **Use my mic** (Chrome or Safari) and talk; small talk is shown as ignored.
4. On G2: scan the QR at https://omotenashi.qolso.com/#g2 in the Even app (Even Hub → developer → Scan QR).

## Feature requests (optional, up to 5)

1. A documented always-on mic mode with a low-power voice-activity detector on the glasses, so only speech crosses Bluetooth.
2. On-device keyword spotting (a wake word) exposed to Even Hub apps.
3. Speaker identity (wearer vs others) as a flag on audio frames.
4. A partial image update (dirty rectangle) for image containers, so a tile change doesn't resend 288×144 pixels.
5. A haptic or LED cue on the R1 ring that an app can trigger for interrupts (a severe allergy).

## Before submitting (owner checklist)

- [ ] Create the public GitHub repo and push (`git remote add origin … && git push -u origin main`).
- [ ] Settings → Pages → Source: GitHub Actions. Custom domain `omotenashi.qolso.com`.
- [ ] Cloudflare, zone qolso.com: CNAME `omotenashi` → `sonozaki7.github.io`, **DNS only** (grey cloud). The wildcard record currently answers with a 521.
- [ ] Optional cloud: A record `omotenashi-api` (proxied) → server, then [deploy/README.md](../deploy/README.md).
- [ ] Telegram: create a bot with @BotFather, add it to a kitchen test group, put the token and chat id in the server secrets, set the webhook.
- [ ] Notion: duplicate the menu as a database with the properties in `apps/server/src/connectors/notion.ts`.
- [ ] Record the video ([DEMO.md](DEMO.md)), release `omotenashi.ehpk`, fill the TODO links above.
