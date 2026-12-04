#!/bin/bash
# AFK Bot keepalive: restart bot kalau node index.js tidak jalan.
# Dijalankan tiap 10 menit via cron Muse. Pakai flock supaya tidak bentrok.
exec 9>/tmp/afkbot-keepalive.lock
flock -n 9 || exit 0
cd "$(dirname "$0")"
if pgrep -f "node -r ./proxy-preload.js [i]ndex.js" > /dev/null; then
  exit 0
fi
# Cek juga node index.js biasa (fallback)
if pgrep -f "node [i]ndex.js" > /dev/null; then
  exit 0
fi
# Guard failover: hanya start bot kalau muffu yang holder (afkActive=muffu).
# Kalau bukan holder (atau holder tidak bisa dipastikan karena bridge mati),
# JANGAN start — holder yang jalanin bot. Ini cegah double bot saat standby.
TOKEN_FILE="$HOME/workspace/muse-bridge/bridge-token.txt"
if [ -f "$TOKEN_FILE" ]; then
  ACTIVE=$(curl -s -m 5 "http://127.0.0.1:3003/afk-failover-status?token=$(cat "$TOKEN_FILE")" 2>/dev/null | python3 -c "import sys,json; print(json.load(sys.stdin).get('active',''))" 2>/dev/null)
  if [ "$ACTIVE" != "muffu" ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Standby (afkActive=${ACTIVE:-unknown}), tidak start bot." >> keepalive.log
    exit 0
  fi
else
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] Token bridge tidak ada, tidak start bot (holder tidak pasti)." >> keepalive.log
  exit 0
fi
# Jangan timpa bot.log — bukti crash ikut hilang tiap restart.
# Append saja, dan rotate kalau sudah di atas 5MB.
if [ -f bot.log ] && [ "$(stat -c%s bot.log 2>/dev/null || echo 0)" -gt 5242880 ]; then
  mv -f bot.log bot.log.old
fi
echo "[$(date '+%Y-%m-%d %H:%M:%S')] AFK Bot not running, starting..." >> keepalive.log
echo "[$(date '+%Y-%m-%d %H:%M:%S')] --- keepalive restart ---" >> bot.log
setsid nohup bash run.sh >> bot.log 2>&1 < /dev/null &
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Started, pid $!" >> keepalive.log
