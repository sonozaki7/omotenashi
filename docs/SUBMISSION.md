# DoraHacks submission: owner handoff

The owner will perform the final review and press **Submit**. This document does not claim a submission has been made. Prepared version: **0.2.0**. Review the published release and links before submission.

## Project name

Omotenashi

## Tagline

A little guidance for a new waiter, with the team still in charge.

## Short description (under 300 words)

At fictional Harbor Table, a Yokohama bistro, Aya is starting her first shift. Mei leads the floor, Ken is in the kitchen, and Jun is at the bar. Omotenashi helps Aya learn service on Even G2 while keeping her attention on guests and her team.

Aya finds Dana at table 4, seat 2. When Dana asks for dressing on the side, Aya previews and saves that explicit preference. She can ask the kitchen a separate dietary question, follow the team's acknowledgement and reply, and carry an unanswered question into handover. Seen means acknowledged, not completed. Staff explicitly mark a request complete.

Aya can review a local draft order before explicitly sending a kitchen request. Coach offers service guidance; an experienced colleague still makes the judgment. Practice includes a booked party, a regular with a recorded preference, a walk-in with unknown details, and a busy service.

All guests and records are fictional. The TableCheck booking is a normalized sample, not a live connection; the Notion menu and guide are demo records. Telegram replies and receipts are simulated. There is no real POS integration. A guest's dietary note is not clearance, and the app does not guarantee allergy safety or choose a safe substitute.

The browser demo needs no account or cloud connection. The film uses real app code with scripted speech and receipts, not live microphone, Telegram or hardware footage. Physical G2 testing has not been performed.

## Tracks

- **Main:** Messaging & News — team requests, acknowledgements and follow-up, demonstrated with simulated Telegram interactions.
- **Second:** AI Assistants & Work — service learning and handover; existing Notion and Calendar adapters are fixture-tested only.
- **Special prize:** Best Telegram integration — demo receipts and replies are simulated, not live delivery evidence.

## Links

| | |
|---|---|
| Repository | https://github.com/sonozaki7/omotenashi |
| Website and simulator | https://omotenashi.qolso.com |
| Demo film | https://omotenashi.qolso.com/media/omotenashi-demo.mp4 |
| App package | `omotenashi.ehpk` on the [latest release](https://github.com/sonozaki7/omotenashi/releases/latest) |
| Glasses app QR | https://omotenashi.qolso.com/#g2 (opens https://omotenashi.qolso.com/app/) |

## How to test

1. Open the website and select a **Practice scenario**. Start with **First shift**, the booked party; later compare the regular, walk-in and busy-service cases.
2. Use **Focus table** and **Guest**, or the arrows and **Tap**, to find Dana at table 4, seat 2. Unknown details are not invented. **Coach** starts on for guidance.
3. Under **Try a practice example**, choose the guest-note example to open its preview, or type `note table 4 seat 2 prefers dressing on the side` and press **Preview**. Cancel or allow it to save; explore the guest note.
4. Preview `tell the kitchen table 4 seat 2 asks about dairy in tomato soup`. Open **Messages** to explore the simulated acknowledgement and reply. Seen does not mean the question is resolved.
5. Explore the table and menu to prepare and review a draft order, then explicitly send the kitchen request. Check the handover for the still-open dietary follow-up. No real order or Telegram message is sent.

## Access and limitations

The public cloud HTTPS route remains unfinished, and no dedicated Telegram token has been supplied. Practice does not depend on either. Real TableCheck API access is not implemented or approved; production access requires merchant authorization and a data processing agreement. Notion and Calendar adapters are fixture-tested only. The website controls simulate an R1 ring for a dining-room role where the venue permits wearables.

## Owner's final check

- Open the website, watch the 2:32 film, and try a note and the order draft/send journey.
- Download `omotenashi.ehpk` from release **v0.2.0**. Even portal beta upload is optional and is not claimed here.
- Keep the fictional-data, simulated-connection and hardware limitations in the entry. Do not present Practice as a live Telegram or TableCheck integration.
- Review the DoraHacks entry and press **Submit** yourself. No submission has been made by the agent.

## Optional API requests

1. Documented low-power voice activation and practical microphone behavior on G2.
2. Kana and kanji support in the G2 system font.
3. A way to distinguish the wearer from other speakers in audio.
4. Partial image updates for changed display areas.
5. An app-controlled R1 haptic or light cue.
