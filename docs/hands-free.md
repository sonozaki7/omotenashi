# Hands-free: is it possible, and how it works

**Short answer: yes, with one hardware unknown.** An omakase chef can run the whole counter without touching the R1 ring. The open question is cost on real hardware (battery and Bluetooth), not whether the platform allows it.

## Why it is possible

| Fact | Source |
|---|---|
| An Even Hub app can open the G2 microphone (`bridge.audioControl(true, AudioInputSource.Glasses)`) and receives raw 16 kHz s16le PCM frames as events. | SDK 0.0.16 types; used in Pinpoint. |
| The mic stream may stay open as long as the app needs it. | Even Realities hosts, mid-hackathon Q&A (Nov 25 2026), recorded in Pinpoint's `docs/host-qa-notes.md`. |
| Display updates must stay at a few frames per second. | Same Q&A. Omotenashi only redraws on change and counts down at 1 update/second. |
| Bring your own speech-to-text. | Same Q&A. Omotenashi Cloud runs whisper.cpp (base.en). |

## How the app uses it

1. **Open mic, cut into utterances.** The same energy gate as Pinpoint's push-to-talk (`SilenceGate`), tuned shorter: an utterance needs 0.35 s of speech and ends after 0.9 s of quiet, or at 8 s. Silence is never sent anywhere.
2. **Transcribe, then drop the audio.** One utterance at a time, in order. The server deletes the temp file in `finally` and logs only route, status and time.
3. **Route** (`routeUtterance` in [shared/intents.ts](../shared/intents.ts)):

| Lane | Examples | What happens |
|---|---|---|
| Control | "yes", "cancel", "back", "undo", "skip" | Same as a tap / double-tap. "back" never exits the app by voice. |
| Staff phrase | "table 4 wants the check", "seat 3 done", "86 the pie", "fire 2", or anything after **"Omo, …"** | Parsed by fixed rules; shown 3 s, then saved. |
| Question | "does the chowder have dairy?" | Answer card; changes nothing. |
| Suggestion | a guest: "I'm allergic to sesame"; the chef: "Next, Hokkaido scallop…" | Allergy: waits 10 s for "yes", else discarded. Course call-out: 3 s, then the next course goes out. |
| Everything else | small talk | Dropped immediately. Not stored, not shown. |

4. **Other people's voices are a feature, carefully.** The mic hears guests. Their dietary statements become *suggestions* attached to the seat the chef is looking at; nothing a guest says is ever applied without the wearer's "yes". The app cannot tell the wearer's voice from others; a staff-shaped phrase from a guest ("table 4 wants the check") would be treated like the wearer's, and the 3-second confirm with "cancel" is the guard. Speaker enrolment on the server is the next step if that proves noisy.

## Risks and how they are handled

| Risk | Mitigation |
|---|---|
| Battery and BLE bandwidth with the mic always open | Unknown until measured on hardware. Hands-free is a setting; off, the app uses push-to-talk (hold the ring), which Pinpoint already ran. |
| Loud dining room, misheard numbers | Staff grammar is narrow (table/seat numbers, a short dish list); every action is shown for 3 s; "undo" exists; allergies are never cleared by voice, only added or swapped. |
| Latency | Whisper base.en took about 1.8 s per utterance on Pinpoint Cloud. Streaming STT (the hosts suggested Deepgram) is a drop-in replacement behind `Transcriber`. |
| Recording laws (e.g. two-party consent states) | Nothing is recorded or kept; audio exists only until transcribed. Still, a small table card ("our staff use voice assistants; nothing is recorded") is the honest default and is recommended in the README. |
| A model inventing an action | Only push-to-talk sentences that the rules cannot place go to Claude, and `validateAction` drops any table, dish or allergen that is not on the floor. |

## What to measure on a real G2

1. Battery drain per hour with the mic open versus closed.
2. PCM frame cadence over Bluetooth with the display updating.
3. Word accuracy for "table four / seat two / eighty-six" at 70 dB background.
4. Whether the temple tap and ring still deliver events while the mic stream is open.
