# Omotenashi Cloud deployment

`https://omotenashi-api.qolso.com` → your Linux server (SSH alias in `OMOTENASHI_DEPLOY_HOST`) behind Cloudflare.
Same shape as Pinpoint Cloud, on its own port, folder, container and certificate, so the two never touch.

| Where | What |
|---|---|
| `$OMOTENASHI_DEPLOY_HOST:/srv/apps/omotenashi-cloud` | synced copy (apps/server, shared, deploy) |
| `/srv/apps/omotenashi-cloud/secrets.env` | optional connector secrets, mode 600, never synced |
| `/etc/nginx/sites-available/omotenashi-api.qolso.com` | from `deploy/nginx-omotenashi-api.conf` |
| Docker | project `omotenashi-cloud`, container on `127.0.0.1:4393`, volume `omotenashi-cloud_omotenashi-data` |
| Cloudflare zone `qolso.com` | proxied A record `omotenashi-api` → server IP |

The image bakes whisper.cpp `v1.9.6` and `ggml-base.en.bin` (pinned, sha256 checked), runs Node 22 as uid 10001 on a read-only root filesystem.

## Current preparation status (2026-11-28)

The later **0.2.0** waiter demo updates the static website and package only. The historical cloud checks below apply to the older **0.1.1** container, not to a deployed 0.2.0 server. The cloud was not redeployed as part of the waiter-demo release.

- The isolated service is deployed on the existing host, version 0.1.1, with a healthy container. Source hashes were checked against the tested local files. Pinpoint's container was not restarted.
- Server-loopback checks passed for cross-origin headers (including `Origin: null`), saving/reading a note and building a rule-based handover. A nine-second clip of the demo's synthetic narration was transcribed successfully by the installed Whisper model. This is not a live microphone or G2 test.
- The public API's HTTPS setup was blocked by the preparation environment. The public URL is **not ready**, even though the container is healthy. Finish the first-time HTTPS step below, then require public health and workflow checks.
- No Omotenashi bot token or team groups were available, so Telegram is `dry-run`, Claude is off, and there is no verified real delivery/Seen/reply round trip. Do not reuse Pinpoint's bot, which has its own receiver.
- The public website, demo film and G2 Practice mode are independent of this service.

## First time

```bash
# 1. DNS: Cloudflare, zone qolso.com, A record omotenashi-api -> <server IP>, proxied.
# 2. Bootstrap HTTP challenge, issue the certificate, then enable HTTPS:
export OMOTENASHI_ACME_EMAIL=you@example.com
./deploy/setup-https.sh
# 3. Build the isolated container and require a successful public health check:
./deploy/deploy.sh
```

## Connectors (optional)

Put `KEY=value` lines in `/srv/apps/omotenashi-cloud/secrets.env` (see `apps/server/.env.example`), then `./deploy/deploy.sh`.
For local use, put the same settings in `apps/server/.env`. Keep both files private.

### Telegram team chats

1. Create a bot with **@BotFather**. Save its token as `TELEGRAM_BOT_TOKEN` and add the bot to each team group.
2. By default, the bot sees replies to it and messages addressed to it, such as commands or mentions. To receive ordinary group text, use **`/setprivacy` → Disable** in BotFather, then remove and re-add the bot to each group. Only turn this on for groups whose members expect their messages on the glasses.
3. Before starting polling or registering a webhook, send a message the bot can see in each group. Run `npm --prefix apps/server run telegram:chats` from the repo root. It lists titles, types and IDs from pending updates without clearing them. It cannot list old chats with no pending messages.
4. Set `OMOTENASHI_ROOM` to the team code staff enter on their devices. Set `TELEGRAM_CHANNELS` to the group IDs: for example `kitchen=-1001234567890,manager=-1009876543210`. Use one distinct group per channel. The venue's own channels keep their names (`kitchen`, `bar`, `manager`, `host` for the diner; `kitchen`, `front`, `manager`, `sake` for the counter). Any other ID becomes a team chat in the team room too: hotel teams `frontdesk`, `housekeeping`, `concierge` and `maintenance` come with their own icons and spoken names ("reception", "rooms", "engineering"), and an unknown ID such as `spa` becomes a plain chat called Spa. Add `notes=...` to share saved notes; leave it out to keep them on the floor. For kitchen only, `TELEGRAM_CHAT_ID` or the older `TELEGRAM_KITCHEN_CHAT` still works. A `kitchen` entry in the map takes precedence.

Pick **one** way to receive updates:

- **Polling (laptop, no public URL):** set `TELEGRAM_POLL=1`. If the bot already has a webhook, remove it with Telegram's [deleteWebhook](https://core.telegram.org/bots/api#deletewebhook) without dropping pending updates. Run one poller per bot. Stop it before using the chat discovery command.
- **Webhook (public HTTPS):** leave `TELEGRAM_POLL=0`, set a strong random `TELEGRAM_WEBHOOK_SECRET`, and register `https://omotenashi-api.qolso.com/api/telegram` with [setWebhook](https://core.telegram.org/bots/api#setwebhook). Use the same secret in Telegram and on the server. For example, with a private local `apps/server/.env`:

```bash
node --env-file=apps/server/.env --input-type=module <<'JS'
const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret } = process.env;
if (!token || !secret) throw new Error("Set the bot token and webhook secret first");
const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    url: "https://omotenashi-api.qolso.com/api/telegram",
    secret_token: secret,
    allowed_updates: ["message", "callback_query"],
  }),
}).catch(() => null);
if (!response?.ok || !(await response.json()).ok) throw new Error("Telegram did not register the webhook");
console.log("Webhook registered");
JS
```

Try a message to the manager, a reply in the group, and the **Seen** and **On it** buttons. `sent` means Telegram accepted the post, not that someone read it. Without a token or channel mapping, sends log what they would post and do not claim delivery. Private practice rooms never post. Floors and message history live in memory and reset on restart. A team code is shared access, not individual sign-in; do not use a public demo code for real guest details.

### Shift handover and voice

Send `POST /api/handover?mode=counter` (or `mode=floor`) with JSON `{}` and the same `X-Omotenashi-Device` and `X-Omotenashi-Room` headers as the floor. It returns `{ text, channel, posted, via }` and adds the handover to the manager chat on the glasses. `posted` is true only when Telegram accepted it from the configured team room. With `ANTHROPIC_API_KEY`, Claude may shorten the summary (`via: "claude"`). If Claude is off, unavailable, or does not select intact phrases from the original, the server uses the original (`via: "rules"`).

`POST /api/voice` takes raw 16 kHz, signed 16-bit little-endian PCM audio and returns only `{ text }`. Claude is never used for voice. Open room-mic audio (`purpose=room`) returns an empty string for speech the shared router ignores. Press-to-talk (`purpose=ptt`) returns the transcript for the glasses to route.

## Roll back

```bash
ssh $OMOTENASHI_DEPLOY_HOST 'docker compose -p omotenashi-cloud -f /srv/apps/omotenashi-cloud/deploy/compose.yml down -v && sudo rm -rf /srv/apps/omotenashi-cloud'
ssh $OMOTENASHI_DEPLOY_HOST 'sudo rm -f /etc/nginx/sites-enabled/omotenashi-api.qolso.com /etc/nginx/sites-available/omotenashi-api.qolso.com && sudo nginx -t && sudo systemctl reload nginx'
ssh $OMOTENASHI_DEPLOY_HOST 'sudo certbot delete --cert-name omotenashi-api.qolso.com'
# then delete the Cloudflare record omotenashi-api
```

Nothing else on the server is touched: other sites, certificates and containers belong to other products.
