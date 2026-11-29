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
- Practice uses a bundled fictional menu and service guide. A separate owner-connected service now reads **17 actual Notion menu records** from a dedicated Harbor Table area, including descriptions, pairings and training tips. The wider Coach service guide is still bundled; Google Calendar remains fixture-tested only.
- Shift notes come from the guest's explicit words entered by the waiter. Source notes and unknown fields remain distinct; the demo does not invent guest history.
- Telegram replies and receipts in **Practice** remain simulated. The current short film also includes a clearly labelled earlier real owner-demo reply. The separate **@omotenashi_harbor_demo_bot** and dedicated Kitchen, Floor lead and Bar groups are real. Actual sends, Seen acknowledgements and owner replies were verified in all three groups through the isolated service. The public app was also verified sending a kitchen request and showing a real Seen acknowledgement and owner reply. Access requires a private room code; the bot is not open anonymously. See the separate [live acknowledgement and reply recording](https://omotenashi.qolso.com/media/omotenashi-live-telegram.mp4), which begins after the message was delivered. See [live connector evidence and access](docs/LIVE-DEMO.md).

A reported restriction or guest note is not verified dietary clearance. The app does not guarantee allergy safety or automatically select a safe substitute. The kitchen and venue must follow their own checks.

## Evidence and limitations

The current 2:54 narrated film uses actual public browser Practice captures and one labelled earlier real owner-demo Telegram reply. It is silent, uses typed input and is not physical hardware or live-microphone footage. No physical G2 testing has been performed. The earlier counter experience remains a secondary compatibility mode, not evidence for the waiter scenario. The **0.3.0** connected demo and its submission package remain preserved as historical evidence. The **0.4.0 customer beta** adds durable accounts and personal content, account recovery/export/deletion, and a Free reader. The dedicated connected demo remains owner-only and fictional. This beta is not a production restaurant deployment or a physical-hardware certification.

## Customer beta and pricing

- **Free — $0:** personal text/training reader and fictional Practice. An account can keep up to 100 documents (100,000 characters each), export them, or delete its data. No payment or paid AI key is required.
- **Venue pilot — planned $2.99/month:** one venue, up to three staff and 30 pooled voice minutes. Live purchase and general customer connector setup are not enabled yet. Optional advanced AI with the customer's own API key is planned, not currently available.
- **Stripe test checkout only:** test transactions do not charge money and do not unlock a real paid venue. Only a verified live merchant, live price and signed live event can grant paid access. A checkout return URL is never proof of payment.
- Customer authentication is pinned to the trusted account API. Custom demo endpoint links cannot receive a saved customer session. Signing in detaches the owner-only demo connection.
- **Codex / Claude curriculum setup:** dictate or paste your source, export it, run the [small local connector](tools/curriculum-connector/README.md) with your already signed-in subscription, then import and review the lessons in the Free account panel. Both actual CLIs produced verified source-quoted lessons; no API key or hosted coding-agent service is required. The app also accepts short 16 kHz mono PCM WAV voice memos. Browser dictation depends on the browser's speech service; review all transcripts.
- Customer accounts/content and floor state use private SQLite files in `OMOTENASHI_DATA_DIR`. Telegram delivery attempts are recorded before the network call; an unknown result is not automatically resent. External provider messages remain at their provider after account deletion.
- [Customer beta release notes](docs/release-0.4.0.md) list evidence and remaining launch limits. [Deployment and rollback](deploy/README.md) preserve current data; local snapshots are not proof of off-host recovery.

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

The browser and glasses app share service logic with the film and server. See [deployment notes](deploy/README.md) and [voice notes](docs/voice.md) for details. Public pricing and a direct Stripe test checkout are available; no real charges or live venue activation are enabled. Practice needs no account.

MIT. See [LICENSE](LICENSE). Not affiliated with Even Realities, TableCheck, Telegram, Notion, Google or Anthropic.

### 0.4.2 judge demo

The main demo is now a 2:54 narrated working-product walkthrough, with actual Free-account setup, a fresh Claude curriculum and the same saved lesson opened in the official G2 simulator. The approved 39-second film remains the marketing teaser. [Film and evidence](docs/DEMO.md). Physical glasses remain unverified.
