const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'polls.json');

function load() {
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify({ nextId: 1, polls: [] }, null, 2));
  }
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf-8'));
}

function save(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

module.exports = {
  addPoll(question, options, channelId) {
    const data = load();
    const id = data.nextId++;
    data.polls.push({ id, question, options: JSON.stringify(options), channel_id: channelId });
    save(data);
    return id;
  },

  getPolls() {
    return load().polls;
  },

  deletePoll(id) {
    const data = load();
    const before = data.polls.length;
    data.polls = data.polls.filter(p => p.id !== id);
    save(data);
    return data.polls.length < before;
  },
};
