const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'polls.json');
const ACTIVE_PATH = path.join(__dirname, 'active_polls.json');
const CONFIG_PATH = path.join(__dirname, 'guild_config.json');

function load(filePath, def) {
  if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, JSON.stringify(def, null, 2));
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}
function save(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

// ─── polls ───
function addPoll(question, options, channelId, guildId, days = null) {
  const data = load(DB_PATH, { nextId: 1, polls: [] });
  const id = data.nextId++;
  data.polls.push({ id, question, options: JSON.stringify(options), channel_id: channelId, guild_id: guildId, days: days ? JSON.stringify(days) : null });
  save(DB_PATH, data);
  return id;
}

function getPollsByGuild(guildId) {
  return load(DB_PATH, { nextId: 1, polls: [] }).polls.filter(p => p.guild_id === guildId);
}

function getPollsForToday() {
  const todayDow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' })).getDay();
  return load(DB_PATH, { nextId: 1, polls: [] }).polls.filter(p => {
    if (!p.days) return true;
    return JSON.parse(p.days).includes(todayDow);
  });
}

function getAllPolls() {
  return load(DB_PATH, { nextId: 1, polls: [] }).polls;
}

function deletePoll(id, guildId) {
  const data = load(DB_PATH, { nextId: 1, polls: [] });
  const before = data.polls.length;
  data.polls = data.polls.filter(p => !(p.id === id && p.guild_id === guildId));
  save(DB_PATH, data);
  return data.polls.length < before;
}

// ─── active_polls ───
function getActivePoll(messageId) {
  const data = load(ACTIVE_PATH, {});
  return data[messageId] || null;
}

function saveActivePoll(messageId, pollData) {
  const data = load(ACTIVE_PATH, {});
  data[messageId] = pollData;
  save(ACTIVE_PATH, data);
}

// ─── guild_config ───
function getConfig(guildId) {
  const data = load(CONFIG_PATH, {});
  return data[guildId] || {};
}

function setConfig(guildId, key, value) {
  const data = load(CONFIG_PATH, {});
  if (!data[guildId]) data[guildId] = {};
  data[guildId][key] = value;
  save(CONFIG_PATH, data);
}

module.exports = {
  addPoll, getPollsByGuild, getPollsForToday, getAllPolls, deletePoll,
  getActivePoll, saveActivePoll,
  getConfig, setConfig,
};
