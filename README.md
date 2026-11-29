# Omotenashi

**A little guidance for a new waiter, with the team still in charge.**

Omotenashi is a hospitality practice experience for Even G2. At the fictional Harbor Table bistro in Yokohama, Aya is starting her first shift. Mei leads the floor, Ken works in the kitchen, and Jun is at the bar. Aya welcomes Dana Rivera at table 4, seat 2, learns what Dana says, and asks her team when she needs help. Coach helps a new colleague learn; experienced staff provide judgment.

| Try it | Link |
|---|---|
| Website and practice simulator | https://omotenashi.qolso.com |
| Demo film | https://omotenashi.qolso.com/media/omotenashi-demo.mp4 |
| G2 app | https://omotenashi.qolso.com/#g2 (opens `/app/`), or `omotenashi.ehpk` from the [latest release](https://github.com/sonozaki7/omotenashi/releases/latest) |
| Submission text | [Judge instructions and limitations](docs/SUBMISSION.md) |

## Practice a service

Choose a scenario: a booked party, a regular with a recorded preference, a walk-in whose details are unknown, or a busy service. Use guided navigation and the simulated R1 ring controls to explore tables, guest details, the menu, messages and notes. The ring interaction is for a dining-room role where the venue permits wearables.

In the booked-party example, Dana's dressing preference is initially unknown. Aya can record Dana's explicit request for dressing on the side as a voice or typed note, preview it, and save it. A separate kitchen request asks about dairy in tomato soup. Acknowledgement or **Seen** means someone has seen a request, not that it is complete. Staff can explicitly mark it complete; an open follow-up remains in the handover to Mei.

Aya can also prepare an order locally, review the draft, and explicitly send a kitchen request. This is a demonstration workflow, not a real point-of-sale (POS) connection. Coach offers service steps and explanations; it does not replace an expert's decisions.

## Where the information comes from

- The booking is a **normalized fictional TableCheck snapshot**, not raw API data or a live connector. Real TableCheck API access is neither implemented nor approved; production access would require merchant authorization and a data processing agreement.
- The menu and service guide are fictional examples of venue-owned Notion records. Existing Notion and Google Calendar adapters have been tested with fixtures only, not verified as live venue integrations.
- Shift notes come from the guest's explicit words entered by the waiter. Source notes and unknown fields remain distinct; the demo does not invent guest history.
- Telegram replies and receipts in Practice are simulated. A dedicated Telegram token has not been supplied, and the public cloud HTTPS route remains unfinished. Practice works without either. See [cloud setup](deploy/README.md).

A reported restriction or guest note is not verified dietary clearance. The app does not guarantee allergy safety or automatically select a safe substitute. The kitchen and venue must follow their own checks.

## Evidence and limitations

The film uses real app code with a fixed clock and scripted speech and receipts; it is not footage of a live microphone, Telegram connection or physical hardware. No physical G2 testing has been performed. The earlier counter experience remains a secondary compatibility mode, not evidence for the waiter scenario. This workflow is packaged as **0.2.0**. It is a self-contained Practice demo, not a production restaurant deployment.

## Current display examples

These are renders of the real app state, not photographs through G2.

| Guest note learned this shift | Review an unsent order |
|---|---|
| ![Dana at table 4 seat 2 with the dressing note](docs/media/hud-waiter-guest.png) | ![Salmon draft with explicit send action](docs/media/hud-waiter-order-draft.png) |

The product hypothesis is strongest for new or temporary dining-room staff learning a venue and sharing work with experienced colleagues. This demo does not establish customer demand, service-time savings or real-shift usability; those need trials with a restaurant.

## Development

Node.js 22.13 or newer:

```sh
npm run setup
npm run check
npm run dev:glasses
npm run dev:web
npm run dev:server
npm run pack
npm run video
```

The browser and glasses app share service logic with the film and server. See [deployment notes](deploy/README.md) and [voice notes](docs/voice.md) for details. Proposed venue pricing is not implemented; there is no billing.

MIT. See [LICENSE](LICENSE). Not affiliated with Even Realities, TableCheck, Telegram, Notion, Google or Anthropic.
