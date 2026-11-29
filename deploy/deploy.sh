#!/usr/bin/env bash
# Stage source without replacing the live tree, take a local safety snapshot,
# build an immutable image, recreate only this app, then require public health.
set -euo pipefail
HOST="${OMOTENASHI_DEPLOY_HOST:?set OMOTENASHI_DEPLOY_HOST to the SSH alias of your server}"
REMOTE_DIR=/srv/apps/omotenashi-cloud
PUBLIC_URL="${OMOTENASHI_PUBLIC_URL:-https://omotenashi-api.qolso.com}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHA="$(git -C "$ROOT" rev-parse HEAD)"
NONCE="$(openssl rand -hex 4)"
RELEASE="$(date -u +%Y%m%dT%H%M%SZ)-${SHA:0:12}-$NONCE"
if [ "${OMOTENASHI_SKIP_BUILD:-0}" = 1 ]; then
  echo 'Skipping builds is no longer supported: every release needs a distinct tested image.' >&2
  exit 2
fi
printf 'Staging release %s (local working tree; SHA identifies its base)\n' "$RELEASE"
ssh "$HOST" "sudo -n install -d -o \$(id -u) -g \$(id -g) '$REMOTE_DIR'; umask 077; mkdir -p '$REMOTE_DIR/releases'; mkdir '$REMOTE_DIR/releases/$RELEASE'"
COPYFILE_DISABLE=1 tar -czf - -C "$ROOT" \
  --exclude 'apps/server/node_modules' --exclude 'apps/server/.data' --exclude 'apps/server/.env*' \
  apps/server/src apps/server/package.json apps/server/package-lock.json apps/server/tsconfig.json shared deploy \
  | ssh "$HOST" "tar -xzf - -C '$REMOTE_DIR/releases/$RELEASE'"
printf '%s\n' "$SHA" | ssh "$HOST" "cat > '$REMOTE_DIR/releases/$RELEASE/BASE_COMMIT'"
ssh "$HOST" "bash '$REMOTE_DIR/releases/$RELEASE/deploy/remote-deploy.sh' '$RELEASE'"
for ((i=0; i<20; i++)); do
  if curl -fsS --max-time 5 "${PUBLIC_URL}/api/health" >/dev/null; then
    printf 'Public health OK: %s/api/health\n' "$PUBLIC_URL"
    printf 'Release %s deployed; app workflow checks are still required.\n' "$RELEASE"
    if [ -n "${OMOTENASHI_AUDIT_LOG:-}" ]; then
      [[ "$OMOTENASHI_AUDIT_LOG" =~ ^/[a-zA-Z0-9_./-]+$ ]] || { echo 'Invalid audit path' >&2; exit 2; }
      printf '{"ts":"%s","actor":"thread:omotenashi-cloud-deploy","action":"deploy","subject":"omotenashi-cloud","release":"%s","backup":"LOCAL_PREDEPLOY_ONLY"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$RELEASE" \
        | ssh "$HOST" "sudo -n tee -a '$OMOTENASHI_AUDIT_LOG' >/dev/null"
    fi
    exit 0
  fi
  sleep 3
done
echo 'Container passed local health but public health failed; inspect routing before declaring deployment complete.' >&2
exit 1
