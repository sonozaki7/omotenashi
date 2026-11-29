#!/usr/bin/env bash
# IMAGE-ONLY rollback. Never restores data or runtime secrets, deletes a volume,
# changes DNS/TLS, or touches another project. Review schema compatibility first.
set -euo pipefail
HOST="${OMOTENASHI_DEPLOY_HOST:?set OMOTENASHI_DEPLOY_HOST to the SSH alias of your server}"
RELEASE="${1:?Usage: rollback.sh SNAPSHOT_RELEASE_ID}"
[[ "$RELEASE" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{12}-[a-f0-9]{8}$ ]] || exit 2
ssh "$HOST" bash -s -- "$RELEASE" <<'REMOTE'
set -euo pipefail
umask 077
ROOT=/srv/apps/omotenashi-cloud
BACKUP="$ROOT/backups/$1"
exec 9>"$ROOT/.deployment.lock"
flock -n 9 || { echo 'Another Omotenashi deployment/rollback is running' >&2; exit 1; }
test -f "$BACKUP/previous-image"
sudo -n bash -c 'cd "$1"; sha256sum -c --status SHA256SUMS' bash "$BACKUP"
IMAGE="$(cat "$BACKUP/previous-image")"
[[ "$IMAGE" = "omotenashi-cloud:rollback-$1" ]]
ACTUAL="$(docker image inspect "$IMAGE" --format '{{.Id}}')"
test "$ACTUAL" = "$(cat "$BACKUP/previous-image-id")"
printf 'services:\n  omotenashi-cloud:\n    image: %s\n' "$IMAGE" > "$BACKUP/rollback-image.yml"
# Absolute env_file in the preserved Compose file still reads current secrets.
docker compose -p omotenashi-cloud -f "$BACKUP/compose.yml" -f "$BACKUP/rollback-image.yml" up -d --no-build
for ((i=0; i<60; i++)); do
  if curl -fsS --max-time 5 http://127.0.0.1:4393/api/health >/dev/null; then
    PRIOR="$(cat "$BACKUP/previous-source")"
    case "$PRIOR" in "$ROOT/releases/"*)
      ln -s "$PRIOR" "$ROOT/.rollback-current-$1"
      mv -Tf "$ROOT/.rollback-current-$1" "$ROOT/current";;
      "$ROOT") rm -f "$ROOT/current";;
      *) echo 'Unexpected previous source path' >&2; exit 1;;
    esac
    echo 'Previous image healthy locally. Data and current secrets retained; verify public and customer workflows.'
    exit 0
  fi
  sleep 3
done
echo 'Rollback health failed; no data was restored or deleted.' >&2
exit 1
REMOTE
