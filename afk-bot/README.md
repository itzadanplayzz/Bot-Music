# AFK-Bot

Bot Discord sederhana: join VC dan diam (AFK). Cuma 2 slash command.

## Command
- `/join` — Bot join VC tempat kamu berada, lalu diam (AFK). Tidak muter musik.
- `/dc` — Bot disconnect dari VC.

## Setup
1. Isi `.env` (mode 600, jangan di-commit):
   - `BOT_TOKEN` — token bot Discord.
   - `TEST_GUILD_ID` — ID server untuk testing (command didaftarkan per-guild, muncul instan).
2. `npm install`
3. `bash run.sh` (atau `npm start`)

## Biar bot tidak mati
- `run.sh` punya respawn loop (seperti AetherDL): kalau bot crash, restart otomatis ~5 detik.
- `keepalive.sh` dicek tiap 10 menit via cron Muse (`afk-bot-keepalive`): kalau proses bot tidak jalan, keepalive akan start lagi.
- Nama bot (`AFK-Bot`) diset otomatis saat bot online (username + nickname di guild testing).
- **Auto-rejoin VC**: VC terakhir yang di-join disimpan di `last-vc.json` (per guild). Kalau bot restart/reboot, bot otomatis balik ke VC itu sendiri — jadi time VC jalan terus tanpa perlu `/join` lagi. `/dc` menghapus VC tersimpan di guild itu.
- **Failover ke itz/IRR**: kalau VM muffu mati/reboot, itz atau IRR mengambil alih AFK-Bot (failover reaktif, seperti AetherDL). Prioritas: muffu > itz > IRR. VC terakhir disinkronkan ke bridge (`/afk-vc`) supaya peer pengganti tahu VC mana yang harus di-join. Monitor: `failover-monitor-afk.sh` di tiap peer (endpoint bridge: `/afk-heartbeat`, `/afk-claim`, `/afk-release`, `/afk-failover-status`).

## Catatan
- Bot ini bot terpisah dari AetherDL (token berbeda).
- Testing dulu di server `1546177569118752819` (Especially for bot testing).
- Kalau sudah sesuai, ganti `TEST_GUILD_ID` ke server utama (`asdaw`, 1382229810335453206) lalu restart bot.
- Voice lewat egress proxy (proxy-preload.js, sama seperti AetherDL).
