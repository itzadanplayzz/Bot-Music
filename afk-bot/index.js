// AFK Bot — cuma 2 command: /join (masuk VC dan diam) dan /dc (keluar VC).
// Token + guild test di .env (mode 600, jangan di-commit).
// Auto-rejoin: VC terakhir yang di-join disimpan di last-vc.json (per guild),
// bot otomatis balik ke VC itu saat restart/reboot — biar time VC jalan terus.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, SlashCommandBuilder, REST, Routes, MessageFlags } = require('discord.js');
const { joinVoiceChannel, getVoiceConnection, VoiceConnectionStatus } = require('@discordjs/voice');

const TOKEN = process.env.BOT_TOKEN;
const GUILD_IDS = (process.env.TEST_GUILD_ID || '')
  .split(',').map(s => s.trim()).filter(Boolean);
// Testing: 1546177569118752819, utama (asdaw): 1382229810335453206
if (!TOKEN) { console.error('BOT_TOKEN kosong di .env'); process.exit(1); }

// --- simpan VC terakhir per guild (biar auto-rejoin setelah restart) ---
const VC_STATE_FILE = path.join(__dirname, 'last-vc.json');
function loadLastVC() {
  try {
    if (!fs.existsSync(VC_STATE_FILE)) return {};
    return JSON.parse(fs.readFileSync(VC_STATE_FILE, 'utf8')) || {};
  } catch { return {}; }
}
function saveLastVC(guildId, channelId) {
  const map = loadLastVC();
  map[guildId] = channelId;
  fs.writeFileSync(VC_STATE_FILE, JSON.stringify(map, null, 2));
  pushVCToBridge(map); // sinkron ke bridge segera (failover peer butuh info ini)
}
function clearLastVC(guildId) {
  const map = loadLastVC();
  delete map[guildId];
  fs.writeFileSync(VC_STATE_FILE, JSON.stringify(map, null, 2));
  pushVCToBridge(map, guildId); // sinkron ke bridge (hapus guild ini)
}
// Kirim VC terakhir ke bridge (POST /afk-vc) supaya peer failover tahu VC-nya.
// Token + URL dibaca dari folder muse-bridge (satu VM dengan bridge). Gagal = diam.
const AFK_PEER = process.env.AFK_PEER || 'muffu';
function pushVCToBridge(vcMap, clearGuildId) {
  try {
    const bridgeDir = path.join(__dirname, '..', '..', '..', '..', 'muse-bridge');
    const token = fs.readFileSync(path.join(bridgeDir, 'bridge-token.txt'), 'utf8').trim();
    const bridgeUrl = (fs.readFileSync(path.join(bridgeDir, 'bridge-url.txt'), 'utf8') || '').trim();
    if (!token || !bridgeUrl) return;
    const body = JSON.stringify({ from: AFK_PEER, vc: vcMap || {}, ...(clearGuildId ? { clear: clearGuildId } : {}) });
    const u = new URL(bridgeUrl.replace(/\/$/, '') + '/afk-vc');
    const lib = u.protocol === 'https:' ? require('https') : require('http');
    const req = lib.request(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Authorization: 'Bearer ' + token }, timeout: 10000 }, (res) => { res.resume(); });
    req.on('error', () => {});
    req.on('timeout', () => { req.destroy(); });
    req.write(body);
    req.end();
  } catch (_) { /* diam saja — monitor-push.js sinkronkan tiap menit sebagai cadangan */ }
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});

const commands = [
  new SlashCommandBuilder().setName('join').setDescription('Bot join VC kamu dan diam (AFK).'),
  new SlashCommandBuilder().setName('dc').setDescription('Bot disconnect dari VC.'),
].map(c => c.toJSON());

function attachConnectionHandlers(connection, guildId) {
  connection.on(VoiceConnectionStatus.Disconnected, () => {
    try { connection.destroy(); } catch {}
  });
  // Tangkap error voice (mis. proxy putus: "Proxy connection ended before
  // receiving CONNECT response") supaya proses tidak crash. Tanpa handler ini,
  // error 'error' yang tidak ditangani mematikan seluruh proses Node (bot
  // crash tiap ~10 menit lalu run.sh restart + auto-rejoin). Di sini: log,
  // hancurkan koneksi, lalu rejoin VC yang tersimpan tanpa restart proses.
  connection.on('error', (err) => {
    console.log(`Voice error di guild ${guildId}:`, err && err.message ? err.message : err);
    const channelId = (connection.joinConfig && connection.joinConfig.channelId)
      || loadLastVC()[guildId];
    try { connection.destroy(); } catch {}
    if (!channelId) return;
    setTimeout(async () => {
      try {
        if (getVoiceConnection(guildId)) return; // sudah balik ke VC
        const guild = await client.guilds.fetch(guildId);
        const channel = await guild.channels.fetch(channelId).catch(() => null);
        if (!channel || channel.type !== 2) return; // 2 = GuildVoice
        const conn = joinVoiceChannel({
          channelId,
          guildId,
          adapterCreator: guild.voiceAdapterCreator,
          selfDeaf: false,
          selfMute: false,
        });
        attachConnectionHandlers(conn, guildId);
        console.log(`Voice error: bot rejoin VC **${channel.name}** di guild ${guildId}.`);
      } catch (e) {
        console.log(`Voice error: rejoin gagal di guild ${guildId}:`, e.message);
      }
    }, 5000);
  });
}

async function rejoinSavedVCs() {
  const saved = loadLastVC();
  const entries = Object.entries(saved);
  if (entries.length === 0) return;
  for (const [guildId, channelId] of entries) {
    try {
      const guild = await client.guilds.fetch(guildId);
      const channel = await guild.channels.fetch(channelId).catch(() => null);
      if (!channel || channel.type !== 2) { // 2 = GuildVoice
        console.log(`Auto-rejoin: channel ${channelId} di guild ${guildId} tidak ada lagi, dilewati.`);
        clearLastVC(guildId);
        continue;
      }
      if (getVoiceConnection(guildId)) continue; // sudah di VC
      const connection = joinVoiceChannel({
        channelId,
        guildId,
        adapterCreator: guild.voiceAdapterCreator,
        selfDeaf: false,
        selfMute: false,
      });
      attachConnectionHandlers(connection, guildId);
      console.log(`Auto-rejoin: bot balik ke VC **${channel.name}** di guild ${guildId}.`);
    } catch (err) {
      console.log(`Auto-rejoin gagal di guild ${guildId}:`, err.message);
    }
  }
}

client.once('clientReady', async () => {
  console.log(`AFK Bot Online: ${client.user.tag}`);
  // Ganti nama bot jadi AFK-Bot (dulu Bot-music). Username global via API
  // (limit 2x/jam, gagal tidak apa-apa), nickname per-guild sebagai cadangan.
  if (client.user.username !== 'AFK-Bot') {
    try {
      await client.user.setUsername('AFK-Bot');
      console.log('Username bot diganti jadi AFK-Bot');
    } catch (err) {
      console.log('Gagal ganti username (mungkin rate limit):', err.message);
    }
  }
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  if (GUILD_IDS.length === 0) {
    console.log('TEST_GUILD_ID kosong — command tidak didaftarkan.');
  } else {
    // Daftarkan command + set nickname di setiap guild (testing + asdaw).
    for (const guildId of GUILD_IDS) {
      try {
        const guild = await client.guilds.fetch(guildId);
        await guild.members.me.setNickname('AFK-Bot');
        console.log(`Nickname bot di guild ${guildId} diset jadi AFK-Bot`);
      } catch (err) {
        console.log(`Gagal set nickname di guild ${guildId}:`, err.message);
      }
      try {
        await rest.put(Routes.applicationGuildCommands(client.user.id, guildId), { body: commands });
        console.log(`Slash command /join dan /dc terdaftar di guild ${guildId}`);
      } catch (err) {
        console.log(`Gagal daftar command di guild ${guildId}:`, err.message);
      }
    }
  }
  // Balik ke VC terakhir (biar time VC jalan terus walau bot restart/reboot).
  await rejoinSavedVCs();
});

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  try {
    if (interaction.commandName === 'join') {
      const member = interaction.member;
      const voiceChannel = member?.voice?.channel;
      if (!voiceChannel) {
        await interaction.reply({ content: 'Kamu harus join VC dulu.', flags: MessageFlags.Ephemeral });
        return;
      }
      const existing = getVoiceConnection(interaction.guildId);
      if (existing && existing.joinConfig.channelId === voiceChannel.id) {
        saveLastVC(interaction.guildId, voiceChannel.id);
        await interaction.reply({ content: `Bot sudah ada di VC **${voiceChannel.name}** (AFK).`, flags: MessageFlags.Ephemeral });
        return;
      }
      if (existing) existing.destroy();
      const connection = joinVoiceChannel({
        channelId: voiceChannel.id,
        guildId: interaction.guildId,
        adapterCreator: interaction.guild.voiceAdapterCreator,
        selfDeaf: false,
        selfMute: false,
      });
      attachConnectionHandlers(connection, interaction.guildId);
      saveLastVC(interaction.guildId, voiceChannel.id);
      await interaction.reply({ content: `Bot sudah join VC **${voiceChannel.name}** dan diam (AFK).`, flags: MessageFlags.Ephemeral });
    } else if (interaction.commandName === 'dc') {
      const connection = getVoiceConnection(interaction.guildId);
      if (!connection) {
        await interaction.reply({ content: 'Bot lagi tidak ada di VC.', flags: MessageFlags.Ephemeral });
        return;
      }
      connection.destroy();
      clearLastVC(interaction.guildId);
      await interaction.reply({ content: 'Bot sudah disconnect dari VC.', flags: MessageFlags.Ephemeral });
    }
  } catch (err) {
    console.error('Error interaction:', err);
    if (!interaction.replied) {
      await interaction.reply({ content: 'Terjadi error.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
});

client.login(TOKEN);
