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

## Current connector status (2026-11-30)

- The isolated service now runs the Harbor Table scenario (`OMOTENASHI_SCENARIO=harbor-table`) using fictional guests. Shared team rooms do not run scripted messages, replies or receipts.
- A dedicated Telegram bot and three groups are configured: Kitchen, Floor lead (`manager`) and Bar. Privacy remains enabled: staff reply to the bot or use its acknowledgement buttons. Actual sends, owner replies and Seen acknowledgements have been read back through the service in all three groups. This is a demo with the owner playing a team member, not restaurant staff testing.
- The dedicated personal Notion workspace area contains 17 actual menu records. Menu descriptions, pairings and tips import successfully. The runtime connection has read-only content access, no user/comment/agent access, and no access to Pinpoint pages. The larger Coach guide stays bundled. Unsupported or combined allergen tags reject the import rather than silently disappearing; use a separate supported tag per category.
- Secrets and the private room code are only in the protected runtime environment, not the repository. Do not print them or put the room code in a URL, public page, film or release asset.
- The dedicated HTTPS setup succeeded on 2026-11-30. The public `/api/health` returned HTTP 200 and version 0.3.0; A separate public app test joined the private room, sent a kitchen request, and displayed the real Telegram Seen acknowledgement and owner reply while the request remained open. The public app also returned all 17 Notion menu rows including an edited tip. The [live recording](https://omotenashi.qolso.com/media/omotenashi-live-telegram.mp4) begins after delivery and shows the acknowledgement and reply.
- Pinpoint was not restarted. The public Practice website and existing film remain simulated and independent of the connected service. See [evidence and access](../docs/LIVE-DEMO.md).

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
