# Demo film

| | |
|---|---|
| **Full demo** (2:01) | [docs/media/omotenashi-demo.mp4](media/omotenashi-demo.mp4), online at https://omotenashi.qolso.com/media/omotenashi-demo.mp4 |
| **Teaser** (0:36) | [docs/media/omotenashi-teaser.mp4](media/omotenashi-teaser.mp4): the title, the shellfish clash, the kitchen message and the close |
| **Poster and subtitles** | [poster](media/omotenashi-demo-poster.jpg) · [SRT](media/omotenashi-demo.srt) |
| **Re-render** | `npm run video` (one command; see [video/README.md](../video/README.md)) |

## What the film is

Every frame of the glasses is drawn by the real app code: the same state machine, screen builder and painter that run on G2 and in the website simulator. A stage page drives it on a fixed clock with ring gestures and with scripted transcripts that go through the app's own voice handler. The team-chat card beside the glasses shows exactly what the floor stored (the outgoing text, its delivery, the replies). The data is the Practice service, and the film says so on screen. It does not show a live microphone or a live Telegram group; replies and receipts are scripted.

Narration is AI-generated on this Mac with Kokoro-82M (voice `af_heart`, Apache-2.0), as in Pinpoint's film. There is no music.

## Scenes

| Time | Chapter | Scene | What happens on the glasses |
|---|---|---|---|
| 0:00 | Title | Hospitality, heads-up, on Even G2 | Title card. |
| 0:06 | The counter | Read the counter at a glance | Eight seats, course 3 of 14, who is still eating, Now and Next. |
| 0:15 | The counter | Introduce the next bite | The course card: golden-eye snapper from Chiba, the prep, the line to say. |
| 0:25 | The counter | Remember the small things | A swipe to seat 2: left-handed (angle the nigiri), less rice, an anniversary, seven visits, favorite anago. |
| 0:35 | The counter | Catch the shellfish clash | Hotate is next and seat 3 has a severe shellfish allergy: the full-screen interrupt with the alternative the menu lists, kanpachi, and a reminder to verify it with the kitchen. One tap records it. |
| 0:47 | The counter | Leave a note by voice | "note seat 3 prefers less rice": the three-second confirm, then the note on the seat. |
| 0:57 | The counter | Talk to the back kitchen | "tell the back two more uni for seat 5": pending, sent, Seen, then Ken's reply in Messages. |
| 1:09 | Training | Learn before a live shift | Coach: the omakase steps of service ("Serve nigiri", what to say, why), then the glossary (aburi). |
| 1:21 | The floor | Keep table service on track | Rosie's Diner: a clam chowder ticket clashes with Dana's shellfish allergy at table 4; the swap to tomato soup; the table card with the next step of service. |
| 1:34 | The team | Reach housekeeping | A hotel's team chats: "message housekeeping room 412 needs towels", Seen, and the reply. |
| 1:45 | The team | Hand over the shift | Back at the counter, one tap sends the manager the handover: course, who is still eating, the swaps, the seat 3 note, the open reply. |
| 1:55 | Close | Every guest, every course, every allergy. Heads up. | omotenashi.qolso.com, Install on G2. |

## Changing it

Scenes are data in [video/src/scenes.ts](../video/src/scenes.ts): the narration, the on-screen caption, a minimum length, and timed beats (ring gestures, a spoken sentence, a floor event such as an incoming team message, a delivery receipt). A scene lasts as long as its narration plus padding, or its minimum. The teaser reuses whole scenes. After an app change, `npm run video` re-renders the demo, the teaser, the poster and the subtitles, and fails if a scripted moment (a swap, a delivery, a reply) did not happen.
