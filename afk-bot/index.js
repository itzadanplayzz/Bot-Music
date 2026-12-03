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
}
function clearLastVC(guildId) {
  const map = loadLastVC();
  delete map[guildId];
  fs.writeFileSync(VC_STATE_FILE, JSON.stringify(map, null, 2));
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
