# Omotenashi submission assets

The app source, website, backend, deployment instructions and demo evidence are in this repository. This directory also includes the actual installable package, not only a link to a GitHub Release. The owner performs the final review and submits to DoraHacks.

## Deliverables in the repository

| Item | Repository file |
|---|---|
| Current installable Even Hub package, version 0.4.2 | [omotenashi-0.4.2.ehpk](omotenashi-0.4.2.ehpk) |
| Historical 0.3.0 package | [omotenashi.ehpk](omotenashi.ehpk) |
| Red project icon used for the persistent Telegram bot avatar | [omotenashi-telegram.png](../brand/omotenashi-telegram.png) |
| Original red vector artwork | [favicon.svg](../apps/site/favicon.svg) |
| Current 2:54 narrated judge film | [omotenashi-demo.mp4](../docs/media/omotenashi-demo.mp4) |
| Practice teaser | [omotenashi-teaser.mp4](../docs/media/omotenashi-teaser.mp4) |
| Main-film subtitles | [omotenashi-demo.srt](../docs/media/omotenashi-demo.srt) |
| Separate actual Telegram acknowledgement/reply recording | [omotenashi-live-telegram.mp4](../docs/media/omotenashi-live-telegram.mp4) |
| Live-recording descriptions | [omotenashi-live-telegram.vtt](../docs/media/omotenashi-live-telegram.vtt) |
| Paste-ready entry and judge instructions | [SUBMISSION.md](../docs/SUBMISSION.md) |
| Live verification, access and limitations | [LIVE-DEMO.md](../docs/LIVE-DEMO.md) |
| Deployment and connector setup | [deployment instructions](../deploy/README.md) |
| Application source | [glasses](../apps/glasses/) · [website](../apps/web/) · [server](../apps/server/) · [shared logic and fictional data](../shared/) |

The historical `omotenashi.ehpk` package is byte-for-byte identical to the publicly downloaded **v0.3.0** release asset. It represents the tested release whose source is commit `ac3a3b80181370a694044a049bf9f4b2ee25458b`. Later production work on main does not change the provenance of this package; rebuild and replace it for the next release.

From the repository root, verify the package, icon and media:

```sh
shasum -a 256 -c submission/SHA256SUMS.txt
```

## What is real, and what remains simulated

The public API and private-code connected app were verified with 17 actual Notion menu records and real Telegram send/Seen/reply round trips in the dedicated Kitchen, Bar and Floor lead groups. The live clip begins after delivery, is cropped for privacy and shortens idle time. It was recorded before the bot's red avatar was applied; the current bot uses the red icon linked above. Public Practice is fictional training. The current main film shows actual account setup, Claude execution, saved cloud content and official G2 simulator output, plus browser Practice and a labelled crop from the earlier real owner-demo reply. No physical G2/R1, real microphone, restaurant-staff trial, TableCheck/POS connection or allergy-safety guarantee is claimed for this release.

## Bot branding

The red PNG is rendered from the repository's existing favicon, with a light background and padding for Telegram's circular avatar crop. It is the persistent profile photo of **@omotenashi_harbor_demo_bot**, set through official BotFather `/setuserpic` and independently read back through Telegram's API. App deployments do not change this Telegram profile setting. Reuse this file if the avatar needs to be restored; do not substitute a personal avatar or another project's icon.

## Credentials are intentionally not committed

The Telegram token, Notion token and private room code are runtime credentials, not submission assets. They stay in the protected service environment. Configuration examples and setup instructions are included, but publishing live credentials would expose the owner's accounts and let others post to private groups. All restaurant and guest data in the repository are fictional.

## 0.4.0 customer / AI-work beta

`omotenashi-0.4.0.ehpk` is the newer app package. Verify it from the repository root with:

```sh
shasum -a 256 -c submission/SHA256SUMS-0.4.0.txt
```

It adds Free account content/reader and the optional local Codex / Claude curriculum workflow. See [quick AI setup](../docs/AI-WORK-SETUP.md) and [release evidence and limits](../docs/release-0.4.0.md). The original `omotenashi.ehpk`, original checksums, films and 0.3.0 proof above remain unchanged historical artifacts. Physical G2/R1 remains unverified; Stripe is test-only.

## 0.4.1 cinematic / easier entry

[0.4.1 package](omotenashi-0.4.1.ehpk) opens Practice without account setup. An optional Free-account disclosure opens only on request or a remembered sign-in. [Install instructions](../apps/site/install.html) separate the Even Hub developer QR from a browser try-out. [Test checkout](../apps/site/checkout.html) opens a direct Stripe test Payment Link without creating an Omotenashi account. A complete $2.99 test-card payment was verified; its disposable subscription was canceled and test customer deleted. No live venue activation or real charges.

The historical [39-second silent film, now the teaser](../docs/media/omotenashi-teaser.mp4), [source](../video/cinematic/), [provenance](../video/cinematic/provenance.json) and [QA](../video/cinematic/QA.md) replaced the old green film for 0.4.1; 0.4.2 now serves the narrated judge demo at the main film URL. The old 0.3.0 package and release remain historical, not current app installation instructions. `SHA256SUMS.txt` checks the current repository media; `SHA256SUMS-0.4.1.txt` checks the new package.

## 0.4.2 current judge film

[Package](omotenashi-0.4.2.ehpk) · [Package checksum](SHA256SUMS-0.4.2.txt) · [174-second narrated main film](../docs/media/omotenashi-demo.mp4) · [39-second marketing teaser](../docs/media/omotenashi-teaser.mp4) · [Editable judge-film source and raw captures](../video/judge/). Official simulator evidence is new; physical G2/R1 remains unverified. The 0.4.1 entries above describe that earlier release.
