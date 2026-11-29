# Demo film: Aya's first shift

The film follows a fictional new waiter at Harbor Table, an eight-table bistro in Yokohama. It shows how training and teamwork can help Aya serve a guest, while leaving dietary decisions to the kitchen.

| Asset | File |
|---|---|
| Full film (about 2:32) | [Demo](media/omotenashi-demo.mp4) |
| Teaser (about 0:35) | [Teaser](media/omotenashi-teaser.mp4) |
| Supporting assets | [Poster](media/omotenashi-demo-poster.jpg) · [Subtitles](media/omotenashi-demo.srt) |
| Re-render | `npm run video` — see [video instructions](../video/README.md) |

## The story

1. Aya starts her first shift with floor lead Mei. A simulated booking snapshot and venue guide help her get oriented; the host confirms the seat assignments.
2. At table 4, Dana Rivera sits in seat 2 and has reported a shellfish restriction. Her dressing preference is initially unknown. Aya checks a menu and Coach card; neither clears a dietary question.
3. Dana asks for dressing on the side. Aya's scripted voice transcript previews the note before it is saved to her guest card.
4. Dana asks whether the tomato soup contains dairy. Aya asks the kitchen. A simulated **Seen** receipt is only an acknowledgement. Ken says he must check the garnish and preparation, so the question remains **open**.
5. Aya drafts salmon for seat 1. The draft creates no kitchen ticket. An explicit send produces an internal order effect; it does not send to a real point-of-sale system or choose a substitute for Dana.
6. A walk-in example starts with unknown preferences. Aya's handover to Mei retains both the dressing note and the open dairy question for follow-up.

## What is real in the recording

The recording uses the app's actual shared model, state engine, screen builder and glasses painter, driven by a fixed timeline. Gestures, speech transcripts, message statuses and replies are scripted; the accompanying team panel displays the resulting demo state. The teaser reuses the title, note and closing scenes. Narration is generated locally; see the [render instructions](../video/README.md) for the voice and fallback.

**This is a fictional practice, not a live service recording.** It does not demonstrate a live microphone, physical Even G2, real Telegram room, TableCheck or Notion connection, or a real kitchen/POS ticket. The separate owner-connected service now has verified real Notion menu import and a real Telegram send/reply/Seen round trip; those checks are **not in this recording**. A separate public-app test sent a kitchen request and showed the real Telegram Seen acknowledgement and owner reply. The [separate live recording](https://omotenashi.qolso.com/media/omotenashi-live-telegram.mp4) starts after delivery and shows the acknowledgement and reply, not the send. The connected app requires a private room code; it is not an anonymous bot. See [live connector evidence](LIVE-DEMO.md). See [demo data and sources](DEMO-DATA.md) for exactly what is simulated.
