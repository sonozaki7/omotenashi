# Demo data and source boundaries

Harbor Table is a fictional eight-table neighbourhood bistro in Yokohama. Aya is the new waiter, Mei the floor and shift lead, Ken works in the kitchen and Jun at the bar. The people, venue, bookings, menu and messages are invented for training; they are not customer records.

## Where the practice information comes from

| Shown as | What the demo actually uses | Important boundary |
|---|---|---|
| TableCheck booking snapshot | Fictional, normalized reservation and guest-reported request data. | This is not a raw API response or a working TableCheck connector. The host separately confirms who sits in each seat. |
| Notion venue guide | Fictional manager-maintained menu, ingredients and service steps. | This is not a live Notion connection. The kitchen must verify dietary questions. |
| Telegram team rooms | Simulated kitchen, bar and management messages, receipts and replies. | The film does not connect to a real group. Seen is not an answer or dietary clearance. |
| Guest / waiter | A note explicitly captured during practice and previewed before saving. | Do not infer a preference from a blank record. |

Real integrations would require production data mapping and merchant authorization. There is no live TableCheck connector. The film and public Practice do not use the separate owner-only real Notion/Telegram service described in [live connector evidence](LIVE-DEMO.md). The filmed order's explicit send produces an internal effect, not a real POS ticket. Separately, the public connected app imported 17 actual Notion menu rows including an edited tip, and a real kitchen request received a Seen acknowledgement and owner reply. The [live acknowledgement and reply recording](https://omotenashi.qolso.com/media/omotenashi-live-telegram.mp4) begins after delivery; access uses a private room code.

## The film's guest

Dana Rivera is at table 4, seat 2, with a reported shellfish restriction. Her preferences and history are unknown until explicitly captured. She asks for dressing on the side; Aya previews and saves that note. Her separate dairy-in-tomato-soup question remains open even after Seen and Ken's reply that he is checking garnish and preparation. The handover carries the note and open question forward.

## Other practice variations

The shared sample provides **first shift**, **returning guest**, **walk-in**, and **busy service** variations. A returning guest's recorded preference should still be confirmed; a walk-in has no booking or saved preference, not proof of having none. Busy service adds competing tasks and a handoff. The film shows the first-shift story and a walk-in example, not a recording of every variation.

The fictional source labels and story are in [shared/demo.ts](../shared/demo.ts); the practice floors are in [shared/sample.ts](../shared/sample.ts). They are demonstration data, not evidence of live vendor access.
