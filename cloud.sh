#!/bin/bash
set -eu
: "${NEXT_PUBLIC_SUPABASE_URL:?missing Supabase URL}" "${NEXT_PUBLIC_SUPABASE_ANON_KEY:?missing public key}"
: "${CLOUD_KEY_SECRET:?missing encryption secret}" "${SUPABASE_SERVICE_ROLE_KEY:?missing server key}" "${ADMIN_EMAIL:?missing admin email}"
export SUPABASE_URL="$NEXT_PUBLIC_SUPABASE_URL" NEXT_PUBLIC_SCENE_LOCAL=0
export INTERNAL_AI_BACKEND_URL=http://127.0.0.1:8000
export SCENE_TEAM_DIR=/data/team HF_HOME=/data/cache YOLO_CONFIG_DIR=/data/yolo HOME=/home/scene
install -d -o scene -g scene /data /app/web/.next/cache
cd /data
gosu scene env -u SUPABASE_SERVICE_ROLE_KEY -u CLOUD_KEY_SECRET python -m uvicorn main:app --app-dir /app/api --host 127.0.0.1 --port 8000 &
api=$!
cd /app/web
HOSTNAME=0.0.0.0 PORT="${PORT:-3000}" gosu scene node server.js &
web=$!
trap 'kill "$api" "$web" 2>/dev/null || true' EXIT
wait -n "$api" "$web"
exit 1
