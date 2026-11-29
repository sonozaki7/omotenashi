# Connected Harbor Table demo: verified live

Checked **2026-11-30 (JST)**. The HTTPS service and real Notion/Telegram connections work. All restaurant and guest data remain fictional. The owner will perform the final submission.

## Try the right experience

- **Public Practice:** [website](https://omotenashi.qolso.com). No account, private code or cloud is needed. Its menu, messages and receipts are simulated.
- **Owner-connected app:** [public app](https://omotenashi.qolso.com/app/). Expand **Connect your restaurant** and use the private team code. Never put the code in a URL, chat, screenshot or release. Anonymous visitors do not get an open bot.
- **Separate live recording:** [actual Telegram acknowledgement and reply](https://omotenashi.qolso.com/media/omotenashi-live-telegram.mp4). The message was delivered before recording begins; the clip shows the real acknowledgement and reply returning to the app. Cropped for privacy, idle time shortened, typed input. No microphone or physical-glasses claim.
- **Main 2:32 film:** still a fixed-clock, scripted Practice story, not live integration evidence. It has not been relabelled as live.

## Actual resources

- Personal Notion workspace **So**: **Omotenashi — Harbor Table Demo**, with a **Harbor Table — Demo Menu** database containing 17 dishes. Existing Pinpoint pages were unchanged.
- **Omotenashi Harbor Table Demo** Notion connection: read-only access to the demo parent and children, no user information, comments or agent capabilities. Menu descriptions, pairings and tips import; the larger Coach guide stays bundled.
- Dedicated bot **@omotenashi_harbor_demo_bot**, with **Harbor Table Demo - Kitchen**, **Harbor Table Demo - Floor lead** and **Harbor Table Demo - Bar** groups. Owner and bot only; no existing business groups or other products' bots were reused. Bot privacy remains on.

## Verified business workflow

1. The public `/app/` joined the private room, showed **Harbor Table** and **Telegram configured**. The code was transferred privately, not put in the URL or tool output.
2. A kitchen request typed into that app reached the actual Telegram Kitchen group. Clicking the real **Seen** button returned a `seen` status to the public app's display.
3. The owner replied through Telegram as **so**, acting as kitchen: garnish and shared preparation still need checking. The actual reply appeared in full on the app display. The outgoing request remained unresolved; acknowledgement did not provide dietary clearance or completion.
4. Bar and Floor lead also passed actual public-app send → Telegram Seen/reply → public-app readback checks. Notes are not broadcast to a notes group.
5. Actual Notion API readback verified all 17 seeded records, dietary labels and tips. A coffee-tip edit made through the personal Notion UI then reached the service automatically on its scheduled sync. This distinguishes real imported data from the bundled fallback.

## Public route and isolation

The documented HTTPS setup succeeded without a tunnel or alternate domain. The dedicated nginx site passed `nginx -t` before reload. The certificate expires **2027-02-27**, with the existing certificate renewal timer active. DNS was not changed in this repair.

- Public `/api/health`: **HTTP 200**, version **0.3.0**, Telegram live.
- Public floor requests succeeded for the website origin and `Origin: null` (Even WebView compatibility); real WebView/hardware use is still unverified.
- API credentials and team code stay in the protected runtime environment, mode 600. Current container logs do not contain those private values.
- Pinpoint's container was not restarted; its start time stayed `2026-11-27T14:04:27.820780093Z`.

Local checks: 49 app/shared tests, 25 server tests, type checks and website/device builds; 14 responsive website layouts/journeys and 18 device-page state/width combinations. These software checks do not establish physical G2/R1 usability or customer demand.

## Owner demonstration

1. Open the connected app in the prepared personal browser session, or enter the private code through its masked connection form. **Telegram configured** describes configuration, not proof that an individual message was delivered.
2. Preview `tell the kitchen table 4 seat 2 asks about dairy in tomato soup`. It can be cancelled before sending.
3. Reply to the bot's post in the dedicated Kitchen group (privacy is enabled) and use **Seen**. The app shows the actual sender and reply. Acknowledgement is not resolution.
4. Use the Floor lead group for handover and Bar for drink requests. No real POS order is created.

## Remaining limits, not fixed by a working demo

- No physical G2/R1, real microphone, restaurant staff trial, service-time savings or customer-demand validation.
- No live TableCheck or POS integration; all booking and guest data are fictional. Calendar is fixture-tested only.
- Supported dietary categories are peanut, treenut, shellfish, fish, dairy, egg, gluten, soy, sesame and alcohol. Unsupported/combined labels reject an import. A blank list is not dietary clearance or proof of absence.
- Menu sync runs at startup and every five minutes. Failed sync retains the prior in-memory menu; production freshness monitoring is not claimed.
- Room codes are shared access, not individual accounts. Floors, notes, messages and acknowledgement history are in memory and reset on restart. No production retention/recovery, self-service onboarding or billing is claimed for this release.
