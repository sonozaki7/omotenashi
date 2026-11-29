# 0.4.0 — Customer Free / sandbox beta

This is a compatible customer workflow addition, so the middle (MAJOR) field moves from 0.3.0 to 0.4.0 under this repository's HUGE.MAJOR.MINOR convention. The preserved `submission/omotenashi.ehpk` remains the exact historical 0.3.0 submission artifact; do not relabel those bytes.

## What changes

- Durable personal accounts, password/recovery-secret sign-in recovery and revocable sessions.
- Free own-content saving, phone/SDK-backed G2 reader, export and account deletion.
- Account-scoped drafts, cleared on sign-out; customer API credentials never follow a custom demo URL.
- Authenticated workspace boundaries, validated actions, room versions, audit metadata and persistent room state.
- A recorded Telegram attempt cannot automatically resend after a crash or unknown network result.
- Explicit live/test billing modes, hosted Stripe Checkout and cancellation portal. Test subscription records stay separate from real paid access.
- Proposed Venue price lowered to **USD 2.99/month**, with three staff and 30 pooled voice minutes planned. Free reading does not need a paid AI service. Customer BYOK (bring your own API key) is not implemented or advertised as available.
- Staged deployment, private pre-deploy snapshots, exact prior image preservation and volume-preserving rollback.
- Small optional local Codex and Claude Code curriculum connectors using existing subscription sign-ins, strict source-quote validation and review-before-save imports. Voice dictation/source export/WAV memo transcription prepare training drafts without automatically changing venue or guest records.

## Local evidence

- Server: 46 tests; strict TypeScript check.
- Glasses: 57 tests; device bundle.
- Real local HTTP + browser journey at 320, 375, 390, 768, 1024 and 1440px: signup, personal save, reload, reader, export, recovery and deletion. No provider calls or production records are used.
- The same integration check uses the real CloudSource and API together: invalid session rejected, Free venue access rejected, two eligible fictional venues isolated, and no fictional guest data supplied to a real venue.
- Regression checks cover test/live event separation, sticky refunds, replaced subscriptions, immediate cancellation, usage key/amount/period conflicts and atomic personal-data deletion.
- Four SQLite backup/isolated-restore fixture tests; shell syntax and diff checks.
- Stripe test catalog verified through the provider API; sandbox $9.99 price retired after confirming it was unused. No real payment has been taken.
- Codex and Claude Code actual CLI calls each generated five validated lessons from fictional Harbor Cafe material; 12 connector tests passed. The browser journey imports both real output files, previews them and saves them through the real local account API. See `tools/curriculum-connector/evidence/verification.json`.
- Actual public Whisper endpoint transcribed a clearly labelled synthetic voice WAV fixture. It was not a human microphone or G2 test. Exact input/transcript and the audio hash are recorded in `tools/curriculum-connector/evidence/voice-transcription.json`.
- The final website design was completed by Claude Opus 5.5 at Max effort. Integrated build and browser smoke checks passed 14 homepage layouts, 14 policy-page layouts, motion checks and the simulator. Art assets and their source scripts are in the repository; image regeneration was not rerun during the release check.

## Public service checks already completed

The customer beta was deployed to the isolated Omotenashi service on 30 November 2026, before the final visual update. Public API version 0.4.0 was read back. A disposable fictional account completed signup, saving a real Claude-generated voice curriculum, export and denial of a real venue write on Free. Its session and content survived an actual container recreation. The public phone-browser app at 390px then completed WAV transcription, actual curriculum import, review/save, reader pagination and export with no page errors. No physical G2 result is claimed.

Stripe readiness is explicitly **test mode**. A provider-hosted subscription Checkout was created and independently retrieved at USD 2.99; the explicit test-confirmation guard rejected a request without acknowledgement. No payment was completed, no real paid entitlement was granted and webhook delivery/payment lifecycle is not claimed verified. The unused Checkout was expired and its disposable Stripe customer deleted. The fictional app account was deleted and its session rejected afterward. Catalog, portal and isolated test webhook remain configured for user testing.

The prior owner-only in-memory demo floor was privately archived before upgrade. The private room code, dedicated bot, red avatar and connector configuration were preserved. Its older Telegram receipts and films remain historical evidence, not a new post-upgrade receipt test.

## Still not a general paid restaurant launch

- Physical G2/R1, actual phone/Bluetooth and Even store review remain unverified.
- Real customer staff enrollment, venue connector credentials and optional BYOK setup remain pilot work. The owner's fictional Telegram/Notion demo is not general customer onboarding.
- Live merchant activation, legal/business verification, live payment/cancellation/refund rehearsal and an appropriate private support channel remain required before live charges.
- Protected host-local snapshots are implemented. Separate NAS enrollment, scheduled encrypted off-host capture, independent restore and actionable monitoring remain unproven.
- Production load/availability targets, external security review, restaurant consent/training, a reviewed data-retention schedule and commercial legal terms remain separate launch gates.

Keep Free usable and billing fail-closed while those gates are unfinished. Do not call test Checkout a live business payment, an SDK compile a worn-device test, or a server-local copy a disaster-recovery backup.
