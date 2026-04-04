require('dotenv').config();
const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');
const db = require('./database');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.MessageContent,
  ],
});

const EMOJI_NUMBERS = ['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟'];

// ─────────────────────────────────────────
// 활성 투표 데이터 저장 (messageId → 투표 정보)
// ─────────────────────────────────────────
const ACTIVE_PATH = path.join(__dirname, 'active_polls.json');

function loadActive() {
  if (!fs.existsSync(ACTIVE_PATH)) fs.writeFileSync(ACTIVE_PATH, '{}');
  return JSON.parse(fs.readFileSync(ACTIVE_PATH, 'utf-8'));
}

function saveActive(data) {
  fs.writeFileSync(ACTIVE_PATH, JSON.stringify(data, null, 2));
}

// ─────────────────────────────────────────
// 임베드 생성 함수 (참여자 목록 포함)
// ─────────────────────────────────────────
function buildPollEmbed(question, options, votes, startedAt) {
  const fields = options.map((opt, i) => {
    const emoji = EMOJI_NUMBERS[i];
    const voters = votes[i] || []; // [{ time, name }, ...]
    const voterText = voters.length === 0
      ? '참여자 없음'
      : voters.map(v => `\`${v.time}\` ${v.name}`).join('\n');

    return {
      name: `${emoji} ${opt} (${voters.length}명)`,
      value: voterText,
      inline: false,
    };
  });

  return new EmbedBuilder()
    .setTitle(`📊 ${question}`)
    .setColor(0x5865F2)
    .addFields(fields)
    .setFooter({ text: '이모지를 클릭해서 투표하세요! • 자동 투표 봇' })
    .setTimestamp(new Date(startedAt));
}

// ─────────────────────────────────────────
// 투표 메시지 전송 함수
// ─────────────────────────────────────────
async function sendPoll(poll) {
  try {
    const channel = await client.channels.fetch(poll.channel_id);
    if (!channel) return;

    const options = JSON.parse(poll.options);
    const startedAt = new Date().toISOString();

    // 빈 votes 초기화
    const votes = {};
    options.forEach((_, i) => { votes[i] = []; });

    const embed = buildPollEmbed(poll.question, options, votes, startedAt);
    const message = await channel.send({ embeds: [embed] });

    // 이모지 반응 추가
    for (let i = 0; i < options.length; i++) {
      await message.react(EMOJI_NUMBERS[i]);
    }

    // 활성 투표에 저장
    const active = loadActive();
    active[message.id] = {
      question: poll.question,
      options,
      votes,
      channelId: channel.id,
      startedAt,
    };
    saveActive(active);

    console.log(`✅ 투표 전송 완료: "${poll.question}" → #${channel.name}`);
  } catch (err) {
    console.error(`❌ 투표 전송 실패 (ID: ${poll.id}):`, err.message);
  }
}

// ─────────────────────────────────────────
// 현재 시간 포맷 (HH:MM)
// ─────────────────────────────────────────
function getKSTTime() {
  return new Date().toLocaleTimeString('ko-KR', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

// ─────────────────────────────────────────
// 반응 추가 이벤트
// ─────────────────────────────────────────
client.on('messageReactionAdd', async (reaction, user) => {
  if (user.bot) return;

  // 부분적으로 불러온 경우 완전히 불러오기
  if (reaction.partial) {
    try { await reaction.fetch(); } catch { return; }
  }

  const active = loadActive();
  const pollData = active[reaction.message.id];
  if (!pollData) return;

  const emojiIndex = EMOJI_NUMBERS.indexOf(reaction.emoji.name);
  if (emojiIndex === -1) return;

  // 같은 항목에 이미 투표한 경우만 무시 (여러 항목 동시 투표 허용)
  const already = (pollData.votes[emojiIndex] || []).some(v => v.userId === user.id);
  if (already) return;

  // 투표 추가
  if (!pollData.votes[emojiIndex]) pollData.votes[emojiIndex] = [];
  pollData.votes[emojiIndex].push({
    userId: user.id,
    name: user.username,
    time: getKSTTime(),
  });

  saveActive(active);

  // 임베드 업데이트
  try {
    const msg = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
    const embed = buildPollEmbed(pollData.question, pollData.options, pollData.votes, pollData.startedAt);
    await msg.edit({ embeds: [embed] });
  } catch (err) {
    console.error('임베드 업데이트 실패:', err.message);
  }
});

// ─────────────────────────────────────────
// 반응 제거 이벤트
// ─────────────────────────────────────────
client.on('messageReactionRemove', async (reaction, user) => {
  if (user.bot) return;

  if (reaction.partial) {
    try { await reaction.fetch(); } catch { return; }
  }

  const active = loadActive();
  const pollData = active[reaction.message.id];
  if (!pollData) return;

  const emojiIndex = EMOJI_NUMBERS.indexOf(reaction.emoji.name);
  if (emojiIndex === -1) return;

  // 투표 제거
  pollData.votes[emojiIndex] = (pollData.votes[emojiIndex] || []).filter(v => v.userId !== user.id);
  saveActive(active);

  // 임베드 업데이트
  try {
    const msg = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
    const embed = buildPollEmbed(pollData.question, pollData.options, pollData.votes, pollData.startedAt);
    await msg.edit({ embeds: [embed] });
  } catch (err) {
    console.error('임베드 업데이트 실패:', err.message);
  }
});

// ─────────────────────────────────────────
// 슬래시 커맨드
// ─────────────────────────────────────────
const commands = [
  new SlashCommandBuilder()
    .setName('addpoll')
    .setDescription('새 투표를 예약 목록에 추가합니다 (관리자 전용)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(opt =>
      opt.setName('question').setDescription('투표 질문').setRequired(true))
    .addStringOption(opt =>
      opt.setName('options').setDescription('투표 항목 (쉼표로 구분, 최대 10개) 예: 항목A,항목B,항목C').setRequired(true))
    .addChannelOption(opt =>
      opt.setName('channel').setDescription('투표를 올릴 채널 (기본: 현재 채널)').setRequired(false)),

  new SlashCommandBuilder()
    .setName('listpolls')
    .setDescription('예약된 투표 목록을 확인합니다 (관리자 전용)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName('deletepoll')
    .setDescription('예약된 투표를 삭제합니다 (관리자 전용)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addIntegerOption(opt =>
      opt.setName('id').setDescription('삭제할 투표 ID').setRequired(true)),

  new SlashCommandBuilder()
    .setName('sendnow')
    .setDescription('예약된 투표를 지금 즉시 전송합니다 (관리자 전용)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
].map(cmd => cmd.toJSON());

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const { commandName } = interaction;

  if (commandName === 'addpoll') {
    const question = interaction.options.getString('question');
    const rawOptions = interaction.options.getString('options');
    const channel = interaction.options.getChannel('channel') || interaction.channel;
    const options = rawOptions.split(',').map(o => o.trim()).filter(Boolean);

    if (options.length < 2) return interaction.reply({ content: '❌ 투표 항목은 최소 2개 이상이어야 합니다.', ephemeral: true });
    if (options.length > 10) return interaction.reply({ content: '❌ 투표 항목은 최대 10개까지 가능합니다.', ephemeral: true });

    const id = db.addPoll(question, options, channel.id);

    const embed = new EmbedBuilder()
      .setTitle('✅ 투표가 예약되었습니다!')
      .setColor(0x57F287)
      .addFields(
        { name: 'ID', value: `\`${id}\``, inline: true },
        { name: '채널', value: `<#${channel.id}>`, inline: true },
        { name: '질문', value: question },
        { name: '항목', value: options.map((o, i) => `${EMOJI_NUMBERS[i]} ${o}`).join('\n') },
      )
      .setFooter({ text: '매일 오전 8시(KST)에 자동으로 전송됩니다.' });

    return interaction.reply({ embeds: [embed], ephemeral: true });
  }

  if (commandName === 'listpolls') {
    const polls = db.getPolls();
    if (polls.length === 0) return interaction.reply({ content: '📭 예약된 투표가 없습니다.', ephemeral: true });

    const embed = new EmbedBuilder()
      .setTitle(`📋 예약된 투표 목록 (총 ${polls.length}개)`)
      .setColor(0xFEE75C);

    for (const poll of polls) {
      const options = JSON.parse(poll.options);
      embed.addFields({ name: `[ID: ${poll.id}] ${poll.question}`, value: `채널: <#${poll.channel_id}>\n항목: ${options.join(', ')}` });
    }

    return interaction.reply({ embeds: [embed], ephemeral: true });
  }

  if (commandName === 'deletepoll') {
    const id = interaction.options.getInteger('id');
    const success = db.deletePoll(id);
    if (!success) return interaction.reply({ content: `❌ ID \`${id}\`에 해당하는 투표를 찾을 수 없습니다.`, ephemeral: true });
    return interaction.reply({ content: `🗑️ ID \`${id}\` 투표가 삭제되었습니다.`, ephemeral: true });
  }

  if (commandName === 'sendnow') {
    const polls = db.getPolls();
    if (polls.length === 0) return interaction.reply({ content: '📭 예약된 투표가 없습니다.', ephemeral: true });
    await interaction.reply({ content: `⏩ ${polls.length}개의 투표를 즉시 전송합니다...`, ephemeral: true });
    for (const poll of polls) await sendPoll(poll);
  }
});

// ─────────────────────────────────────────
// 매일 오전 8시 스케줄러
// ─────────────────────────────────────────
cron.schedule('0 8 * * *', async () => {
  console.log('⏰ 오전 8시 투표 자동 전송 시작...');
  const polls = db.getPolls();
  if (polls.length === 0) { console.log('📭 예약된 투표가 없습니다.'); return; }
  for (const poll of polls) await sendPoll(poll);
}, { timezone: 'Asia/Seoul' });

// ─────────────────────────────────────────
// 봇 로그인
// ─────────────────────────────────────────
client.once('clientReady', async () => {
  console.log(`🤖 봇 로그인 완료: ${client.user.tag}`);

  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  try {
    await rest.put(Routes.applicationCommands(client.user.id), { body: commands });
    console.log('✅ 슬래시 커맨드 등록 완료');
  } catch (err) {
    console.error('❌ 슬래시 커맨드 등록 실패:', err);
  }
});

client.login(process.env.DISCORD_TOKEN);
