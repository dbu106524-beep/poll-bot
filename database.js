const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'polls.json');
const CONFIG_PATH = path.join(__dirname, 'guild_config.json');

// ─── polls.json ───
function load() {
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify({ nextId: 1, polls: [] }, null, 2));
  }
  const data = JSON.parse(fs.readFileSync(DB_PATH, 'utf-8'));
  if (!data.nextId) data.nextId = 1;
  if (!data.polls) data.polls = [];
  return data;
}

function save(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

// ─── guild_config.json ───
function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) fs.writeFileSync(CONFIG_PATH, '{}');
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
}

function saveConfig(data) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(data, null, 2));
}

module.exports = {
  addPoll(question, options, channelId, guildId) {
    const data = load();
    const id = data.nextId++;
    data.polls.push({ id, question, options: JSON.stringify(options), channel_id: channelId, guild_id: guildId });
    save(data);
    return id;
  },

  getPollsByGuild(guildId) {
    return load().polls.filter(p => p.guild_id === guildId);
  },

  getAllPolls() {
    return load().polls;
  },

  deletePoll(id, guildId) {
    const data = load();
    const before = data.polls.length;
    data.polls = data.polls.filter(p => !(p.id === id && p.guild_id === guildId));
    save(data);
    return data.polls.length < before;
  },

  // 서버별 설정 (로그 채널 등)
  getConfig(guildId) {
    const config = loadConfig();
    return config[guildId] || {};
  },

  setConfig(guildId, key, value) {
    const config = loadConfig();
    if (!config[guildId]) config[guildId] = {};
    config[guildId][key] = value;
    saveConfig(config);
  },
};
