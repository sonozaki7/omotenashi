# Voice: notes and team messages

Voice is intended for short, deliberate notes and team messages, with a preview before an action. The film uses **scripted text**, not a microphone or a real conversation. Physical glasses, noisy-room accuracy and live cloud transcription have not been verified for this demo.

## The film's example

Dana tells Aya she prefers dressing on the side. The scripted sentence is “note table 4 seat 2 prefers dressing on the side.” The app shows a preview for three seconds before saving; cancel can stop it, and undo is available for six seconds after the action. This changes the guest card from an unknown preference to an explicitly recorded one. Aya separately asks the kitchen about dairy; a Seen receipt does not answer that question.

Other supported short forms include “tell the kitchen table 4 seat 2 asks about dairy in tomato soup,” and controls such as “yes,” “cancel,” and “undo.” The router recognizes limited note and message forms, not open-ended voice control. Always check the preview: speech recognition can mishear a table, seat or dietary term.

## Routes and limits

- **Film:** scripted transcripts go directly through the app's voice handler; message receipts and replies are simulated.
- **Browser or phone preview:** a typed sentence can exercise the handler. Where the browser supports Web Speech, its microphone recognition can also feed text to it; browser and provider behavior varies.
- **Glasses path:** the code supports ring push-to-talk and an optional hands-free room microphone. Practice mode does not provide real speech transcription. A configured cloud route can send captured audio to the server's Whisper-based transcription service. These routes are not proof of a working microphone on physical G2 hardware or of a ready public service.
- **Cloud transcription:** the implementation uses temporary audio files and attempts to remove them after transcription. This is an implementation detail, not a verified end-to-end privacy guarantee. Review the actual deployment, provider and retention settings before using real guest conversations. The app cannot reliably distinguish staff speech from a guest's voice.
- **Messaging:** the film's team rooms are simulated. The current public API is not ready and dedicated bot credentials are not verified; do not treat the demonstration as live Telegram delivery.

Before using this in service, test physical hardware, microphone permission, recognition in the actual room, network failure, cancellation and privacy practices. Dietary answers must come from a qualified team member, not the voice system or a Seen receipt.
