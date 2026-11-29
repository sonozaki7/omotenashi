# Owner-connected Harbor Table demo

Status checked **2026-11-30 (JST)**. This is separate from the public Practice simulator and 2:32 scripted film. All restaurant and guest data are fictional. The owner remains responsible for the final submission.

## Real resources created

- Personal Notion account: `sou.nozaki@gmail.com`, workspace **So**. Created **Omotenashi — Harbor Table Demo** and its **Harbor Table — Demo Menu** database, with 17 dishes. Existing Pinpoint pages were left unchanged.
- Dedicated Notion connection: **Omotenashi Harbor Table Demo**. Read-only content access limited to the demo parent and its children; no user information, comments or agent capabilities. Menu descriptions, pairings and training tips are imported; the broader Coach guide is still bundled.
- Dedicated Telegram bot: **@omotenashi_harbor_demo_bot**.
- Dedicated groups: **Harbor Table Demo - Kitchen**, **Harbor Table Demo - Floor lead**, **Harbor Table Demo - Bar**. Owner and demo bot only; no existing business chats or other products' bots reused. Default bot privacy stays enabled.

## Verified, and what that proves

- Actual Notion API readback: 17 records; every dietary label and training tip initially matched the seeded fixture. The isolated service logged a successful 17-dish import. A subsequent coffee-tip edit made through the signed-in Notion UI reached the service automatically on its next sync. This distinguishes live data from the bundled fallback.
- Actual app action posted a dairy-question message to the Kitchen group. The owner’s Telegram session, acting as the kitchen, replied that garnish and shared preparation still needed checking. The service received that actual reply under the sender's name, **so**, not a fabricated Ken reply.
- Clicking **Seen** on that bot message changed its service status to `seen`. It did not mark the question complete or provide dietary clearance.
- Bar and Floor lead were also checked with separate actual messages, Seen clicks and owner replies read back through the service. No message was sent to any existing business group.
- Container health and the shared Harbor Table floor work through server loopback. The service reports Telegram configured. There are no timed fake replies or acknowledgement changes in a shared room.

These are internal connector checks, **not** proof of a working public app connection, physical G2/R1 use, a live microphone, actual restaurant staff use or customer demand.

Local checks passed: 49 glasses/shared tests, 25 server tests, server type checking, website/device builds, 14 responsive website layouts and practice journeys, and 18 device connection-state/width combinations. The 0.3.0 package builds locally; no new GitHub release is claimed while public connectivity remains blocked.

## Public access blocker

`https://omotenashi-api.qolso.com/api/health` still returns **404**. DNS points at the intended host, but the dedicated nginx HTTPS site and certificate are absent. The normal deployment fails its public health requirement despite a healthy internal container. The preparation environment blocked the HTTPS bootstrap; no alternate tunnel or domain was introduced.

After HTTPS is enabled, require all of the following before calling the connected demo publicly ready:

1. Public health succeeds, and the real app can load Harbor Table with its private team code.
2. Cross-origin requests work for both the website and the Even WebView (`Origin: null`).
3. A new message entered through the public app appears in the correct Telegram group; a real Seen click and reply return to the display. Test Bar and Floor lead too.
4. A menu edit in Notion is visible after the next successful sync (normally within five minutes). Do not mistake a bundled fallback for fresh Notion data.
5. Keep the team code and API credentials out of URLs, screenshots, films, logs, Git and release assets.

## Owner demonstration steps

1. Open `/app/`, choose **Waiter floor**, and expand **Connect your restaurant**.
2. Use `https://omotenashi-api.qolso.com` and the private room code stored in the protected service environment. Never send that code in chat or publish it. **Telegram configured** describes configuration, not message delivery. **Offline: Practice** means the cloud connection failed.
3. Preview `tell the kitchen table 4 seat 2 asks about dairy in tomato soup`. The preview can be cancelled before it sends.
4. In the dedicated Kitchen group, reply to the bot's post (privacy is on) and use **Seen**. Do not answer the dietary question until actual kitchen checks have been performed; in this fictional demo the owner plays the team role.
5. Use the Floor lead group for handover and the Bar group for drink requests. Guest notes stay in the floor; they are not broadcast to a notes group.

## Important remaining limits

- The published Practice and existing film remain simulated; creating real resources does not turn those recordings into live evidence.
- TableCheck and POS access are not implemented or authorized. No actual booking data or restaurant records were imported. Calendar remains fixture-tested only.
- Supported dietary tags are peanut, treenut, shellfish, fish, dairy, egg, gluten, soy, sesame and alcohol. A blank list is not proof of absence or dietary safety. Unsupported/combined labels reject an import; this is not a complete production allergen system.
- Menu sync runs on startup and every five minutes. Failed sync keeps the prior in-memory menu; freshness monitoring is not production-grade.
- Room codes provide shared access, not individual user accounts. Floors, notes, messages and acknowledgement history are in memory and reset when the service restarts. No production retention/recovery or billing is claimed.
- No physical G2/R1, actual microphone or real-shift usability verification has been performed.
