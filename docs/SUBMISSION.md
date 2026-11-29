# DoraHacks submission: owner handoff

The owner will perform the final review and press **Submit**. This document does not claim a submission has been made. The connected-service release is **0.3.0**; check the latest release and public links before submission. Review the published release and links before submission.

## Project name

Omotenashi

## Tagline

A little guidance for a new waiter, with the team still in charge.

## Short description (under 300 words)

At fictional Harbor Table, a Yokohama bistro, Aya is starting her first shift. Mei leads the floor, Ken is in the kitchen, and Jun is at the bar. Omotenashi helps Aya learn service on Even G2 while keeping her attention on guests and her team.

Aya finds Dana at table 4, seat 2. When Dana asks for dressing on the side, Aya previews and saves that explicit preference. She can ask the kitchen a separate dietary question, follow the team's acknowledgement and reply, and carry an unanswered question into handover. Seen means acknowledged, not completed. Staff explicitly mark a request complete.

Aya can review a local draft order before explicitly sending a kitchen request. Coach offers service guidance; an experienced colleague still makes the judgment. Practice includes a booked party, a regular with a recorded preference, a walk-in with unknown details, and a busy service.

All guests and records are fictional. The TableCheck booking is a normalized sample, not a live connection. Public Practice and the film use bundled menu/guide records and simulated Telegram replies. Separately, an owner-only service has verified actual Notion menu import and real Telegram sends, replies and Seen acknowledgements in three groups. A public app test sent a kitchen request and displayed a real Seen acknowledgement and owner reply. The connected app requires a private room code; the bot is not open anonymously. There is no real POS integration. A guest's dietary note is not clearance, and the app does not guarantee allergy safety or choose a safe substitute.

The browser demo needs no account or cloud connection. The current 2:54 narrated film uses actual browser Practice captures plus a labelled earlier real owner-demo Telegram reply; it is not live-microphone or physical hardware footage. Physical G2 testing has not been performed.

## Tracks

**0.4.0 AI-work addition:** see [quick setup and actual provider evidence](AI-WORK-SETUP.md). Real Notion menu reading plus the real Claude curriculum helper provide a concrete AI Assistants & Work workflow. Codex is also supported locally, but should not be presented as the sole eligibility basis. The owner chooses the final track; the 0.3.0 release retains its historical film and package; the current narrated main film is not footage of the AI setup workflow.

- **Main:** Messaging & News — team requests, acknowledgements and follow-up; Practice is simulated, with a separately verified real Telegram round trip.
- **Second:** AI Assistants & Work — service learning and handover; real Notion menu import is verified; Calendar is fixture-tested only.
- **Special prize:** Best Telegram integration — the dedicated bot has a verified real send/reply/Seen round trip. Public Practice receipts are simulated. The current film’s labelled historical real owner-demo reply is separate from Practice and not physical glasses evidence.

## Links

| | |
|---|---|
| Repository | https://github.com/sonozaki7/omotenashi |
| Website and simulator | https://omotenashi.qolso.com |
| Current 2:54 narrated judge film | https://omotenashi.qolso.com/media/omotenashi-demo.mp4 |
| Separate live Telegram acknowledgement and reply | https://omotenashi.qolso.com/media/omotenashi-live-telegram.mp4 (recording begins after delivery) |
| App package | `omotenashi.ehpk` on the [latest release](https://github.com/sonozaki7/omotenashi/releases/latest) |
| Glasses app QR | https://omotenashi.qolso.com/#g2 (opens https://omotenashi.qolso.com/app/) |

## How to test

1. Open the website and select a **Practice scenario**. Start with **First shift**, the booked party; later compare the regular, walk-in and busy-service cases.
2. Use **Focus table** and **Guest**, or the arrows and **Tap**, to find Dana at table 4, seat 2. Unknown details are not invented. **Coach** starts on for guidance.
3. Under **Try a practice example**, choose the guest-note example to open its preview, or type `note table 4 seat 2 prefers dressing on the side` and press **Preview**. Cancel or allow it to save; explore the guest note.
4. Preview `tell the kitchen table 4 seat 2 asks about dairy in tomato soup`. Open **Messages** to explore the simulated acknowledgement and reply. Seen does not mean the question is resolved.
5. Explore the table and menu to prepare and review a draft order, then explicitly send the kitchen request. Check the handover for the still-open dietary follow-up. No real order or Telegram message is sent.

## Access and limitations

The public app sent a kitchen request and displayed the real Telegram Seen acknowledgement and owner reply; the request remained open. The connected service is owner-only and requires a private room code; the real bot, three dedicated groups and 17-record Notion menu are separate from Practice. Practice remains independent. See [live connector evidence and owner access](LIVE-DEMO.md). Real TableCheck API access is not implemented or approved; production access requires merchant authorization and a data processing agreement. Notion menu import is verified against actual demo records; Calendar remains fixture-tested only. The website controls simulate an R1 ring for a dining-room role where the venue permits wearables.

## Owner's final check

- Open the website, watch the 2:54 film, and try a note.
- Download `omotenashi.ehpk` from release **v0.3.0**. Even portal beta upload is optional and is not claimed here.
- Keep the fictional-data, Practice-versus-connected-service and hardware limitations in the entry. Only the labelled historical owner-demo scene is real Telegram footage; the remaining Practice is fictional. Do not publish the private team code.
- Keep the connected demo private; do not publish its room code. Do not claim production persistence or billing.
- Review the DoraHacks entry and press **Submit** yourself. No submission has been made by the agent.

## Optional API requests

1. Documented low-power voice activation and practical microphone behavior on G2.
2. Kana and kanji support in the G2 system font.
3. A way to distinguish the wearer from other speakers in audio.
4. Partial image updates for changed display areas.
5. An app-controlled R1 haptic or light cue.

## 0.4.2 judge demo update

The main URL now serves the 2:54 narrated film. It includes actual account setup, fresh Claude output and the same saved lesson on the official G2 simulator, not merely phone rendering. The earlier 39-second edit is now the marketing teaser. All restaurant content remains fictional, and physical hardware remains unverified. See [DEMO.md](DEMO.md) and the new [release notes](release-0.4.2.md).
