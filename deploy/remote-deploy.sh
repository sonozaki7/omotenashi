#!/usr/bin/env bash
# Internal entry point invoked by deploy.sh after an isolated source upload.
set -euo pipefail
umask 077
ROOT=/srv/apps/omotenashi-cloud
PROJECT=omotenashi-cloud
RELEASE="${1:?release ID required}"
[[ "$RELEASE" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{12}-[a-f0-9]{8}$ ]] || exit 2
STAGE="$ROOT/releases/$RELEASE"
exec 9>"$ROOT/.deployment.lock"
flock -n 9 || { echo 'Another Omotenashi deployment/rollback is running' >&2; exit 1; }
test -f "$STAGE/deploy/compose.yml"
BACKUP="$ROOT/backups/$RELEASE"
mkdir -p "$ROOT/backups"
chmod 700 "$ROOT/backups"
mkdir "$BACKUP"
PRIOR_DIR="$ROOT"
if [ -L "$ROOT/current" ]; then PRIOR_DIR="$(readlink -f "$ROOT/current")"; fi
case "$PRIOR_DIR" in "$ROOT"|"$ROOT/releases/"*) ;; *) echo 'Unexpected active source path' >&2; exit 1;; esac
if docker inspect "$PROJECT" >/dev/null 2>&1; then
  # Read the actual running container's Compose source, not only `current`:
  # a prior failed health check may have started an image before switching it.
  CONFIG="$(docker inspect "$PROJECT" --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}')"
  CONFIG="${CONFIG%%,*}"
  case "$CONFIG" in
    "$ROOT/deploy/compose.yml"|"$ROOT/releases/"*/deploy/compose.yml) PRIOR_DIR="${CONFIG%/deploy/compose.yml}";;
    "$ROOT/backups/"*/compose.yml) PRIOR_DIR="$(cat "${CONFIG%/compose.yml}/previous-source")";;
    *) echo 'Unexpected live Compose source; inspect before deploying' >&2; exit 1;;
  esac
  case "$PRIOR_DIR" in "$ROOT"|"$ROOT/releases/"*) ;; *) echo 'Unexpected previous source path' >&2; exit 1;; esac
  # Require the known named volume; never snapshot another product or a bind mount.
  VOLUME="$(docker inspect "$PROJECT" --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}')"
  test "$VOLUME" = omotenashi-cloud_omotenashi-data
  DATA="$(docker volume inspect "$VOLUME" --format '{{.Mountpoint}}')"
  IMAGE="$(docker inspect "$PROJECT" --format '{{.Image}}')"
  ROLLBACK_IMAGE="omotenashi-cloud:rollback-$RELEASE"
  docker image tag "$IMAGE" "$ROLLBACK_IMAGE"
  printf '%s\n' "$IMAGE" > "$BACKUP/previous-image-id"
  printf '%s\n' "$ROLLBACK_IMAGE" > "$BACKUP/previous-image"
  printf '%s\n' "$PRIOR_DIR" > "$BACKUP/previous-source"
  cp "$PRIOR_DIR/deploy/compose.yml" "$BACKUP/compose.yml"
  # Privilege is limited to reading the app's known volume and creating its copy.
  sudo -n timeout 180 node "$STAGE/deploy/snapshot-data.mjs" "$DATA" "$BACKUP/data"
  # No credentials are logged; archived copies remain host-local and private.
  tar -czf "$BACKUP/source.tgz" -C "$PRIOR_DIR" apps/server shared deploy
else
  printf 'first-deployment\n' > "$BACKUP/no-prior-container"
fi
if [ -f "$ROOT/secrets.env" ]; then install -m 600 "$ROOT/secrets.env" "$BACKUP/secrets.env"; fi
printf '%s\n' "$RELEASE" > "$BACKUP/release"
printf 'LOCAL_PREDEPLOY_ONLY: no NAS/off-host recovery claim\n' > "$BACKUP/SCOPE"
sudo -n bash -c 'cd "$1"; find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 -r sha256sum > SHA256SUMS; sha256sum -c --status SHA256SUMS' bash "$BACKUP"
printf 'Local safety snapshot: %s\n' "$BACKUP"
IMAGE="omotenashi-cloud:release-$RELEASE"
# Immutable release tag, never overwrite the old :local tag or rollback tag.
docker build -f "$STAGE/deploy/Dockerfile" -t "$IMAGE" "$STAGE"
printf 'services:\n  omotenashi-cloud:\n    image: %s\n' "$IMAGE" > "$STAGE/deploy/release-image.yml"
docker compose -p "$PROJECT" -f "$STAGE/deploy/compose.yml" -f "$STAGE/deploy/release-image.yml" up -d --no-build
for ((i=0; i<60; i++)); do
  if curl -fsS --max-time 5 http://127.0.0.1:4393/api/health >/dev/null; then
    ln -s "$STAGE" "$ROOT/.current-$RELEASE"
    mv -Tf "$ROOT/.current-$RELEASE" "$ROOT/current"
    printf 'Activated release %s; volume and runtime secrets preserved.\n' "$RELEASE"
    exit 0
  fi
  sleep 3
done
echo "Local health failed. New container may be running; inspect before rollback. Snapshot: $BACKUP" >&2
exit 1
