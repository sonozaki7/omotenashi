# Voice: notes and team messages

**Short version.** The glasses act on two kinds of sentences: a **note** ("note seat 3 prefers less rice") and a **message to a team** ("tell the back two more uni for seat 5"). Everything else is ignored, never shown and never stored. Each voice action shows on the glasses for three seconds first; "cancel" wins, and "undo" takes it back.

Moving around the app stays on the R1 ring and the temple touchpad: scroll, tap, double-tap.

## Why only two things

- An omakase chef's hands are in rice and a server's hands hold plates, so the ring is not always reachable. The two things that cannot wait for a free hand are remembering a detail about a guest and asking the team for something.
- Open-ended voice control is hard to make reliable in a loud dining room: misheard numbers, guests' voices, a few seconds of delay. Short, fixed sentences are easy to say, easy to check on the display and easy to cancel.
- What you can say is small enough to learn in one shift, which matters for new staff.

## What you can say

| You say | What happens |
|---|---|
| "note seat 3 prefers less rice" | A note on seat 3: on the guest card and in the shift notes. |
| "seat 2 note: anniversary, candle with dessert" | Same, with the seat first. |
| "note order more yuzu" | A shift note, when no seat or table is named and none is on screen. |
| "tell the back two more uni for seat 5" | A message to **Back kitchen**, about seat 5. |
| "message the manager walk-in for two at 8:30?" | A message to **Manager**. |
| "housekeeping, room 412 needs towels" | A message to **Housekeeping** (a hotel team). |
| "yes" / "send" | Send or save it now instead of waiting three seconds. |
| "cancel" / "no" | Drop it. |
| "undo" | Take back the last note or message (for six seconds). |

A leading "Omo," is allowed and ignored. Number words become digits ("seat five" is seat 5).

## Team channels

Each team is a Telegram group on Omotenashi Cloud. A venue lists its channels and the names people actually say for them:

| Venue | Channels (spoken aliases) |
|---|---|
| Omakase counter | Back kitchen ("the back", "prep"), Front of house ("front", "host"), Manager ("okami", "owner"), Sake ("sommelier") |
| Diner | Kitchen ("the back", "the pass", "line"), Bar, Manager ("management"), Host ("host stand") |
| Hotel | Front desk, Housekeeping, Concierge, Maintenance, Management |

What comes back to the glasses: the delivery of each message (pending, sent, **seen** when someone taps Seen in the group), replies typed in the group, and one-tap quick replies ("On it", "2 min") that the wearer can send back with the ring. Setup is in [deploy/README.md](../deploy/README.md).

## How it works

1. **Listening.** Push-to-talk: hold the ring, speak, release. Hands-free (a setting): an energy gate cuts the open mic into utterances (0.35 s of speech to start, 0.9 s of quiet to end, 8 s at most). Silence is never sent.
2. **Speech to text** on Omotenashi Cloud (whisper.cpp, base.en). The audio is deleted as soon as it is transcribed. For the open mic, the server runs the same router as the glasses and returns nothing for a sentence that is not a note or a message, so small talk never leaves the server.
3. **Routing** on the glasses (`routeUtterance` in [shared/intents.ts](../shared/intents.ts)): control, note, message, or ignore.
4. **Confirm.** The glasses show "To Back kitchen" or "Note · Seat 3" with the words for three seconds. A team message is held for the undo window before it is posted, so "undo" really stops it.

## Privacy

- Nothing is recorded. Audio exists only until it is transcribed.
- Ignored speech is not shown, stored or logged. Server logs hold the route, status and timing only.
- The app cannot tell the wearer's voice from a guest's. The fixed sentences, the three-second confirm and "cancel" are the guards.
- A small table card ("our staff use voice notes; nothing is recorded") is the honest default.

## Limits

- **Not verified on G2 hardware** (none was available): battery and Bluetooth load with the mic open, accuracy in a loud room, and whether ring and temple events still arrive while the mic streams. Push-to-talk is the fallback.
- **Delay.** About 1.5 to 2.5 s from the end of a sentence to the confirm card with Whisper base.en. A streaming speech service (the hosts suggested Deepgram) can replace it behind the `Transcriber` interface.
- **Words from the menu.** Japanese dish names spoken in English sentences are hard for speech recognition. The messages are short and checked on screen before they go.

## What to measure on a real G2

1. Battery drain per hour with the mic open versus closed.
2. PCM frame cadence over Bluetooth while the display updates.
3. Word accuracy for "seat five", "the back", "two more uni" at 70 dB of background noise.
4. Whether temple and ring events still arrive while the mic stream is open.
