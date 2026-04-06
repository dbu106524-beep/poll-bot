const { MongoClient } = require('mongodb');

require('dotenv').config();
const uri = process.env.MONGODB_URI;
console.log('🔍 MONGODB_URI:', uri ? '설정됨 (' + uri.substring(0, 20) + '...)' : '❌ undefined');
let db = null;

async function connect() {
  if (db) return db;
  const client = new MongoClient(uri);
  await client.connect();
  db = client.db('pollbot');
  console.log('✅ MongoDB 연결 완료');
  return db;
}

// ─── polls ───
async function addPoll(question, options, channelId, guildId, days = null) {
  const database = await connect();
  const col = database.collection('polls');
  const last = await col.findOne({}, { sort: { id: -1 } });
  const id = (last?.id ?? 0) + 1;
  await col.insertOne({ id, question, options: JSON.stringify(options), channel_id: channelId, guild_id: guildId, days: days ? JSON.stringify(days) : null });
  return id;
}

async function getPollsByGuild(guildId) {
  const database = await connect();
  return database.collection('polls').find({ guild_id: guildId }).toArray();
}

async function getPollsForToday() {
  const database = await connect();
  const all = await database.collection('polls').find().toArray();
  const todayDow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' })).getDay();
  return all.filter(p => {
    if (!p.days) return true;
    const days = JSON.parse(p.days);
    return days.includes(todayDow);
  });
}

async function getAllPolls() {
  const database = await connect();
  return database.collection('polls').find().toArray();
}

async function deletePoll(id, guildId) {
  const database = await connect();
  const result = await database.collection('polls').deleteOne({ id, guild_id: guildId });
  return result.deletedCount > 0;
}

// ─── active_polls ───
async function getActivePoll(messageId) {
  const database = await connect();
  return database.collection('active_polls').findOne({ messageId });
}

async function saveActivePoll(messageId, data) {
  const database = await connect();
  await database.collection('active_polls').updateOne(
    { messageId },
    { $set: { messageId, ...data } },
    { upsert: true }
  );
}

async function deleteActivePoll(messageId) {
  const database = await connect();
  await database.collection('active_polls').deleteOne({ messageId });
}

// ─── guild_config ───
async function getConfig(guildId) {
  const database = await connect();
  const doc = await database.collection('guild_config').findOne({ guildId });
  return doc ?? {};
}

async function setConfig(guildId, key, value) {
  const database = await connect();
  await database.collection('guild_config').updateOne(
    { guildId },
    { $set: { [key]: value } },
    { upsert: true }
  );
}

module.exports = {
  addPoll, getPollsByGuild, getPollsForToday, getAllPolls, deletePoll,
  getActivePoll, saveActivePoll, deleteActivePoll,
  getConfig, setConfig,
};
