# Omotenashi customer beta — privacy

Updated 30 November 2026. Omotenashi is a Qolso project in public Free/sandbox beta, not a certified restaurant or medical system. Do not put real guest health information, passwords or API keys into this beta.

## What is stored

The account service stores your email, salted password hash, hashed session and recovery secrets, workspace identifiers, saved personal text and usage records in a private application database. Your browser stores its session and an account-scoped local draft. Signing out clears that local draft; saved cloud documents remain until you delete them. You can export saved content or delete your account in the account panel.

Anonymous Practice is fictional. A separate owner-only connected demonstration uses fictional restaurant records and a private room. Customer sign-in detaches that demo connection. The demo's Telegram and Notion connections are not general customer connectors.

## Voice and AI

Browser dictation may send audio to your browser's speech-recognition provider and requires microphone permission. It captures one utterance and only fills a draft. You must review the text before saving.

Importing a WAV voice memo sends it to Omotenashi's self-hosted Whisper speech service. Temporary audio files are removed after processing. The transcript is returned to your draft; no lesson or restaurant action is saved automatically.

The optional local Codex / Claude Code connector sends only the source text you explicitly provide to the selected provider through its already signed-in command-line application. Account authentication remains with that application. It produces a local file for you to review and import. Your provider's own privacy settings and usage limits apply. The ordinary Free reader does not call those services automatically.

## Stripe test mode

Test checkout does not charge real money or unlock a real paid plan. Omotenashi supplies random account/workspace identifiers to Stripe, but does not send your account email when creating a test customer. Stripe's checkout form may ask for an email; use fictional test details and Stripe test payment details, never a real card. Stripe may retain information you enter and its test customer/subscription records. Account deletion removes local billing mappings, not Stripe's provider-side records. No live billing is enabled without separate verified merchant configuration.

## Retention and deletion limits

Saved personal documents and account records are retained until you remove them. Account deletion removes personal documents, local billing mappings and account/owned-workspace usage and subscription rows. Shared restaurant room data, server access logs, opaque payment event IDs, protected backup copies and previously sent provider records are not all erased by that operation. There is no promised automated expiry for them in this beta. Do not use this beta for regulated or sensitive guest records.

Protected pre-deploy safety copies currently remain on the application server. Independent off-host/NAS recovery and a final backup-expiry schedule are not yet verified. No end-to-end encryption or uptime guarantee is claimed.

## Support

Report non-private problems through [the project issue tracker](https://github.com/sonozaki7/omotenashi/issues). Never put passwords, recovery secrets, API keys or guest details into a public issue. Live paid operation and sensitive restaurant data need a suitable private support channel and reviewed retention terms first.
