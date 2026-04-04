const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'polls.json');
const CONFIG_PATH = path.join(__dirname, 'guild_config.json');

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

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) fs.writeFileSync(CONFIG_PATH, '{}');
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
}

function saveConfig(data) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(data, null, 2));
}

module.exports = {
  // days: null = 매일, 배열 = 특정 요일 [0=일,1=월,...,6=토]
  addPoll(question, options, channelId, guildId, days = null) {
    const data = load();
    const id = data.nextId++;
    data.polls.push({
      id,
      question,
      options: JSON.stringify(options),
      channel_id: channelId,
      guild_id: guildId,
      days: days ? JSON.stringify(days) : null,
    });
    save(data);
    return id;
  },

  getPollsByGuild(guildId) {
    return load().polls.filter(p => p.guild_id === guildId);
  },

  // 오늘 요일에 해당하는 투표만 반환
  getPollsForToday() {
    const todayDow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' })).getDay();
    return load().polls.filter(p => {
      if (!p.days) return true; // null = 매일
      const days = JSON.parse(p.days);
      return days.includes(todayDow);
    });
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
