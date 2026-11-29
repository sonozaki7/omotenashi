# Quick AI curriculum setup

The small integration is deliberately a local helper, not a public coding-agent server. It uses your own normally signed-in Codex or Claude Code installation. No API key is put in the glasses app.

## Three steps

1. Open [the app](https://omotenashi.qolso.com/app/?account=1), create a Free account, and paste or dictate your training source. Browser dictation is optional; a short 16 kHz mono PCM WAV memo can also be transcribed. Review voice text, then choose **Export source for Codex / Claude**.
2. On the computer where your assistant is already signed in, run one of these from the repository:

   ```sh
   node tools/curriculum-connector/curriculum.mjs --provider claude --input ~/Downloads/menu-source.txt --output ~/Downloads/curriculum.json
   # Or use the other actual provider:
   node tools/curriculum-connector/curriculum.mjs --provider codex --input ~/Downloads/menu-source.txt --output ~/Downloads/curriculum.json
   ```

3. Choose **Import AI curriculum** in Omotenashi, select `curriculum.json`, review the draft, and choose **Save to my Free account**. Open **Read** to use the phone reader or the SDK-backed G2 reader when connected.

Do not upload guest health information or credentials during this beta. This helper sends only your supplied training source to the chosen provider. It does not crawl your accounts, use the owner's service credentials, run commands from the curriculum, or automatically change restaurant records. It accepts at most five lessons whose body text is quoted exactly from the source. Titles and source correctness still require review.

## Already verified

- Actual Codex and Claude Code calls each produced five source-validated lessons from the fictional Harbor Cafe menu. [Provider evidence](../tools/curriculum-connector/evidence/verification.json).
- The actual public Whisper endpoint transcribed [a synthetic voice fixture](../tools/curriculum-connector/fixtures/synthetic-training.wav). [Exact source/transcript and audio hash](../tools/curriculum-connector/evidence/voice-transcription.json). A separate actual Claude call turned that transcript into four source-quoted lessons.
- The browser test imports both real provider files, previews their contents and saves them through the real local account API. It also checks that a new user's draft does not leak to the next account.
- The public service's real Notion import and owner-only Telegram round trip are separate [0.3.0 evidence](LIVE-DEMO.md), not mocked by this curriculum helper.

This evidence is not a physical G2 microphone test. Browser speech recognition depends on browser support and permission; WAV upload remains a separate path. Provider usage counts toward the user's own plan. General API-key-based setup and a hosted one-click coding-agent service are not implemented.

## Track description for the owner

For an **AI Assistants & Work** entry, describe the real Notion menu read and real Claude curriculum-preparation workflow, then show importing/reviewing/reading that result. Codex is an additional supported local assistant, not a claim that Codex alone appears in the event's eligible-app list. Telegram can be explained as the connected team workflow and special-prize evidence. The owner still chooses the final track and submits the entry; no acceptance or eligibility guarantee is made.

The preserved main film remains a Practice demonstration. Do not describe it as footage of these new live AI calls, a microphone run, or physical glasses.

[Public workflow verification](../tools/curriculum-connector/evidence/public-workflow.json) records the actual public account, voice memo, import/save/read/export and restart checks. [Browser reader screenshot](media/ai-work-reader-browser-0.4.0.png) is from that public app test, not physical glasses. The temporary app account, unused test Checkout and test Stripe customer were removed after verification.
