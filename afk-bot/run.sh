#!/bin/bash
# Jalankan AFK Bot (token di .env, mode 600).
# Respawn loop seperti AetherDL: kalau bot crash, restart otomatis ~5 detik.
cd "$(dirname "$0")"
export https_proxy="${https_proxy:-http://127.0.0.1:8080}"
export HTTPS_PROXY="$https_proxy"
export http_proxy="$https_proxy"
export HTTP_PROXY="$https_proxy"
while true; do
  node -r ./proxy-preload.js index.js >> bot.log 2>&1
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] AFK Bot exited with code $?, restarting in 5s..." >> bot.log
  sleep 5
done
