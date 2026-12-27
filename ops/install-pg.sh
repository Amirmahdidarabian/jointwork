#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /root/jointwork
src=$(cd "$(dirname "$0")/.." && pwd)
container=jointwork-jointwork-1
settings=/root/jointwork-pg
test "$(docker inspect -f '{{.State.Health.Status}}' "$container")" = healthy
test "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/.jointwork-data"}}{{.Name}}{{end}}{{end}}' "$container")" = jointwork_jointwork-data
test "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$container")" = "$PWD"
config=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$container")
IFS=, read -ra paths <<< "$config"
base=(docker compose --project-directory "$PWD" -p jointwork)
for file in "${paths[@]}"; do
  test -f "$file"
  [[ "$file" != */compose.pg.yaml ]]
  base+=(-f "$file")
done
test "$("${base[@]}" ps -q jointwork)" = "$(docker inspect -f '{{.Id}}' "$container")"
docker exec "$container" test -s /app/.jointwork-data/db.json
docker build -t jointwork:pg-v1 "$src"
mkdir -p "$settings"
chmod 700 "$settings"
for key in owner archive app; do
  if [[ ! -e "$settings/$key" ]]; then
    openssl rand -hex 32 > "$settings/$key"
    chmod 444 "$settings/$key"
  fi
done
cp "$src/compose.pg.yaml" "$settings/compose.pg.yaml"
pg=("${base[@]}" -f "$settings/compose.pg.yaml")
printf '#!/bin/bash\nexec ' > "$settings/jw"
printf '%q ' "${pg[@]}" >> "$settings/jw"
printf '"$@"\n' >> "$settings/jw"
chmod 700 "$settings/jw"
"${pg[@]}" config -q
"${pg[@]}" up -d --wait --no-deps jw-primary jw-backup
snapshot=$(mktemp -d "$settings/before-XXXXXXXX")
docker inspect -f '{{.Image}}' "$container" > "$snapshot/image"
printf 'Backup path %s\n' "$snapshot"
trap 'docker start "$container" >/dev/null' ERR
docker stop -t 90 "$container"
docker run --rm --network none --user 0:0 -v jointwork_jointwork-data:/data:ro --entrypoint tar jointwork:pg-v1 -C /data -czf - . > "$snapshot/data.tar.gz"
tar -tzf "$snapshot/data.tar.gz" >/dev/null
"${pg[@]}" run --rm --no-deps jw-import
"${pg[@]}" run --rm --no-deps --entrypoint node jw-scheduler ops/storage.cjs backup
"${pg[@]}" run --rm --no-deps --entrypoint node jw-scheduler ops/storage.cjs list
trap - ERR
"${pg[@]}" up -d --no-deps --no-build --wait --wait-timeout 150 jointwork
"${pg[@]}" up -d --no-deps jw-scheduler
"${pg[@]}" ps
