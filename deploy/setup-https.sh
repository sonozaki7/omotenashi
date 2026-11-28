#!/usr/bin/env bash
# One-time HTTPS enablement for omotenashi-api.qolso.com.
#
# Run this ONLY after the Cloudflare A record `omotenashi-api` -> <your server IP>
# (proxied) exists and HTTP requests reach this server's nginx.
# It enables an HTTP-only challenge site before requesting the certificate,
# then installs the HTTPS site. Existing HTTPS sites stay enabled during renewal.
set -euo pipefail

HOST="${OMOTENASHI_DEPLOY_HOST:?set OMOTENASHI_DEPLOY_HOST to the SSH alias of your server}"
DOMAIN="omotenashi-api.qolso.com"
EMAIL="${OMOTENASHI_ACME_EMAIL:-}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REMOTE_CONFIG="/tmp/omotenashi-api-https-$$.conf"

if [ -n "$EMAIL" ] && [[ ! "$EMAIL" =~ ^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+$ ]]; then
  echo "Invalid ACME email" >&2
  exit 1
fi

if [ -z "$(dig +short "$DOMAIN" A)" ]; then
  echo "DNS for $DOMAIN does not resolve yet; add the Cloudflare A record first." >&2
  exit 1
fi

trap 'ssh "$HOST" "rm -f \"$REMOTE_CONFIG\""' EXIT
scp "$ROOT/deploy/nginx-omotenashi-api.conf" "$HOST:$REMOTE_CONFIG"

ssh "$HOST" "set -e
  sudo -n install -d -m 755 /var/www/omotenashi-api-acme
  if ! sudo -n test -f /etc/letsencrypt/live/${DOMAIN}/fullchain.pem; then
    printf '%s\\n' 'server {' '  listen 80;' '  listen [::]:80;' \
      '  server_name ${DOMAIN};' \
      '  location /.well-known/acme-challenge/ { root /var/www/omotenashi-api-acme; }' \
      '  location / { return 503; }' '}' \
      | sudo -n tee /etc/nginx/sites-available/${DOMAIN} >/dev/null
    sudo -n ln -sfn /etc/nginx/sites-available/${DOMAIN} /etc/nginx/sites-enabled/${DOMAIN}
    sudo -n nginx -t
    sudo -n systemctl reload nginx
  fi
  sudo -n certbot certonly --webroot -w /var/www/omotenashi-api-acme -d '${DOMAIN}' \
    --non-interactive --agree-tos --keep-until-expiring ${EMAIL:+--email '${EMAIL}'}
  sudo -n install -m 644 '${REMOTE_CONFIG}' /etc/nginx/sites-available/${DOMAIN}
  sudo -n ln -sfn /etc/nginx/sites-available/${DOMAIN} /etc/nginx/sites-enabled/${DOMAIN}
  sudo -n nginx -t
  sudo -n systemctl reload nginx
"

echo "waiting for the public endpoint"
status="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "https://${DOMAIN}/api/health")"
if [ "$status" = "200" ]; then
  echo "HTTPS and public health OK"
elif [ "$status" = "502" ]; then
  echo "HTTPS ready; run deploy/deploy.sh to start the container (currently HTTP 502)."
else
  echo "HTTPS configured but public endpoint returned HTTP $status" >&2
  exit 1
fi
