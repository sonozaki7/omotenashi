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

## First time

```bash
# 1. DNS: Cloudflare, zone qolso.com, A record omotenashi-api -> <server IP>, proxied.
# 2. nginx site (HTTP part serves the ACME challenge):
scp deploy/nginx-omotenashi-api.conf $OMOTENASHI_DEPLOY_HOST:/tmp/
ssh $OMOTENASHI_DEPLOY_HOST 'sudo mv /tmp/nginx-omotenashi-api.conf /etc/nginx/sites-available/omotenashi-api.qolso.com'
# 3. Container, then certificate + enable the site:
./deploy/deploy.sh
./deploy/setup-https.sh
```

## Connectors (optional)

Put `KEY=value` lines in `/srv/apps/omotenashi-cloud/secrets.env` (see `apps/server/.env.example`), then `./deploy/deploy.sh`.
Telegram webhook, once the bot token is in place:

```bash
curl -fsS "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  --form-string "url=https://omotenashi-api.qolso.com/api/telegram" \
  --form-string "secret_token=$TELEGRAM_WEBHOOK_SECRET" \
  --form-string 'allowed_updates=["message","callback_query"]'
```

## Roll back

```bash
ssh $OMOTENASHI_DEPLOY_HOST 'docker compose -p omotenashi-cloud -f /srv/apps/omotenashi-cloud/deploy/compose.yml down -v && sudo rm -rf /srv/apps/omotenashi-cloud'
ssh $OMOTENASHI_DEPLOY_HOST 'sudo rm -f /etc/nginx/sites-enabled/omotenashi-api.qolso.com /etc/nginx/sites-available/omotenashi-api.qolso.com && sudo nginx -t && sudo systemctl reload nginx'
ssh $OMOTENASHI_DEPLOY_HOST 'sudo certbot delete --cert-name omotenashi-api.qolso.com'
# then delete the Cloudflare record omotenashi-api
```

Nothing else on the server is touched: other sites, certificates and containers belong to other products.
