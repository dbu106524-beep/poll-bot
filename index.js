require('dotenv').config();
const {
  Client, GatewayIntentBits, REST, Routes,
  SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits,
  ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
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
const OPTION_COLORS = ['🔵','🟢','🔴','🟡','🟠','🟣','⚪','🟤','🔶','🔷'];
const DAY_NAMES = ['일','월','화','수','목','금','토'];
const DAY_PRESETS = {
  '매일': [0,1,2,3,4,5,6], '평일': [1,2,3,4,5], '주말': [0,6],
  '월': [1],'화': [2],'수': [3],'목': [4],'금': [5],'토': [6],'일': [0],
};

function formatDays(days) {
  if (!days) return '매일';
  const parsed = typeof days === 'string' ? JSON.parse(days) : days;
  if (parsed.length === 7) return '매일';
  if (JSON.stringify([...parsed].sort((a,b)=>a-b)) === JSON.stringify([1,2,3,4,5])) return '평일 (월~금)';
  if (JSON.stringify([...parsed].sort((a,b)=>a-b)) === JSON.stringify([0,6])) return '주말 (토,일)';
  return parsed.map(d => DAY_NAMES[d] + '요일').join(', ');
}

function parseDays(input) {
  if (!input || input.trim() === '매일') return null;
  const parts = input.split(',').map(s => s.trim());
  const result = new Set();
  for (const part of parts) {
    if (DAY_PRESETS[part] !== undefined) DAY_PRESETS[part].forEach(d => result.add(d));
  }
  return result.size > 0 ? [...result].sort((a,b)=>a-b) : null;
}

// ─────────────────────────────────────────
// 활성 투표 저장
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
// 서버 닉네임
// ─────────────────────────────────────────
async function getDisplayName(guild, userId) {
  try {
    const member = await guild.members.fetch(userId);
    return member.nickname || member.user.globalName || member.user.username;
  } catch { return null; }
}

// ─────────────────────────────────────────
// 시간 포맷
// ─────────────────────────────────────────
function getKSTTime() {
  return new Date().toLocaleTimeString('ko-KR', {
    timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}
function getKSTFull() {
  return new Date().toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
}

// ─────────────────────────────────────────
// 투표 임베드
// ─────────────────────────────────────────
function buildPollEmbed(question, options, votes, startedAt) {
  const totalVotes = Object.values(votes).reduce((sum, v) => sum + (v?.length || 0), 0);
  const kstDate = new Date(startedAt).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });

  const fields = options.map((opt, i) => {
    const voters = votes[i] || [];
    const count = voters.length;
    const voterText = voters.length === 0
      ? '> *참여자 없음*'
      : voters.map(v => `> \`${v.time}\`  <@${v.userId}> [${v.name}]`).join('\n');
    return { name: `${EMOJI_NUMBERS[i]} ${opt} (${count}명)`, value: voterText, inline: false };
  });

  return new EmbedBuilder()
    .setTitle(`╔══ 📋 ${question} ══╗`)
    .setColor(0x5865F2)
    .addFields(fields)
    .setFooter({ text: `총 ${totalVotes}표 · ${kstDate} · 이모지를 클릭해서 투표하세요!` });
}

// ─────────────────────────────────────────
// 버튼 행
// ─────────────────────────────────────────
function buildActionRow(messageId, optionCount) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`addoption_${messageId}`)
      .setLabel('항목 추가')
      .setEmoji('➕')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(optionCount >= 10),
  );
}

// ─────────────────────────────────────────
// 로그 전송
// ─────────────────────────────────────────
async function sendLog(guildId, embed) {
  try {
    const config = db.getConfig(guildId);
    if (!config.log_channel_id) return;
    const channel = await client.channels.fetch(config.log_channel_id);
    if (channel) await channel.send({ embeds: [embed] });
  } catch (err) { console.error('로그 전송 실패:', err.message); }
}

// ─────────────────────────────────────────
// 투표 메시지 전송
// ─────────────────────────────────────────
async function sendPoll(poll) {
  try {
    const channel = await client.channels.fetch(poll.channel_id);
    if (!channel) return;
    const options = JSON.parse(poll.options);
    const startedAt = new Date().toISOString();
    const votes = {};
    options.forEach((_, i) => { votes[i] = []; });

    const embed = buildPollEmbed(poll.question, options, votes, startedAt);
    const message = await channel.send({ embeds: [embed] });
    const row = buildActionRow(message.id, options.length);
    await message.edit({ embeds: [embed], components: [row] });
    for (let i = 0; i < options.length; i++) await message.react(EMOJI_NUMBERS[i]);

    const active = loadActive();
    active[message.id] = {
      question: poll.question, options, votes,
      channelId: channel.id, guildId: channel.guild?.id || poll.guild_id, startedAt,
    };
    saveActive(active);
    console.log(`✅ 투표 전송: "${poll.question}"`);
  } catch (err) { console.error(`❌ 투표 전송 실패:`, err.message); }
}

// ─────────────────────────────────────────
// 동적 스케줄러
// ─────────────────────────────────────────
let currentCronJob = null;

function startSchedule(hour, minute) {
  if (currentCronJob) currentCronJob.stop();
  currentCronJob = cron.schedule(`${minute} ${hour} * * *`, async () => {
    console.log(`⏰ ${hour}시 ${String(minute).padStart(2,'0')}분 투표 자동 전송 시작...`);
    const polls = db.getPollsForToday();
    if (polls.length === 0) { console.log('📭 오늘 예약된 투표가 없습니다.'); return; }
    for (const poll of polls) await sendPoll(poll);
  }, { timezone: 'Asia/Seoul' });
  console.log(`⏰ 투표 전송 시간 설정: 매일 ${hour}시 ${String(minute).padStart(2,'0')}분`);
}

// ─────────────────────────────────────────
// 반응 추가
// ─────────────────────────────────────────
client.on('messageReactionAdd', async (reaction, user) => {
  if (user.bot) return;
  if (reaction.partial) { try { await reaction.fetch(); } catch { return; } }
  const active = loadActive();
  const pollData = active[reaction.message.id];
  if (!pollData) return;
  const emojiIndex = EMOJI_NUMBERS.indexOf(reaction.emoji.name);
  if (emojiIndex === -1) return;
  const already = (pollData.votes[emojiIndex] || []).some(v => v.userId === user.id);
  if (already) return;

  let displayName = user.username;
  try {
    const guild = client.guilds.cache.get(pollData.guildId);
    if (guild) { const name = await getDisplayName(guild, user.id); if (name) displayName = name; }
  } catch {}

  if (!pollData.votes[emojiIndex]) pollData.votes[emojiIndex] = [];
  pollData.votes[emojiIndex].push({ userId: user.id, name: displayName, time: getKSTTime() });
  saveActive(active);

  try {
    const msg = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
    await msg.edit({ embeds: [buildPollEmbed(pollData.question, pollData.options, pollData.votes, pollData.startedAt)], components: [buildActionRow(msg.id, pollData.options.length)] });
  } catch {}

  await sendLog(pollData.guildId, new EmbedBuilder()
    .setColor(0x57F287).setTitle('✅ 투표 참여')
    .addFields(
      { name: '투표', value: pollData.question, inline: true },
      { name: '항목', value: `${EMOJI_NUMBERS[emojiIndex]} ${pollData.options[emojiIndex]}`, inline: true },
      { name: '참여자', value: `${displayName} (<@${user.id}>)`, inline: false },
      { name: '시각', value: getKSTFull(), inline: true },
    ).setTimestamp());
});

// ─────────────────────────────────────────
// 반응 제거
// ─────────────────────────────────────────
client.on('messageReactionRemove', async (reaction, user) => {
  if (user.bot) return;
  if (reaction.partial) { try { await reaction.fetch(); } catch { return; } }
  const active = loadActive();
  const pollData = active[reaction.message.id];
  if (!pollData) return;
  const emojiIndex = EMOJI_NUMBERS.indexOf(reaction.emoji.name);
  if (emojiIndex === -1) return;
  const voter = (pollData.votes[emojiIndex] || []).find(v => v.userId === user.id);
  pollData.votes[emojiIndex] = (pollData.votes[emojiIndex] || []).filter(v => v.userId !== user.id);
  saveActive(active);

  try {
    const msg = reaction.message.partial ? await reaction.message.fetch() : reaction.message;
    await msg.edit({ embeds: [buildPollEmbed(pollData.question, pollData.options, pollData.votes, pollData.startedAt)], components: [buildActionRow(msg.id, pollData.options.length)] });
  } catch {}

  await sendLog(pollData.guildId, new EmbedBuilder()
    .setColor(0xED4245).setTitle('❌ 투표 취소')
    .addFields(
      { name: '투표', value: pollData.question, inline: true },
      { name: '항목', value: `${EMOJI_NUMBERS[emojiIndex]} ${pollData.options[emojiIndex]}`, inline: true },
      { name: '취소한 사람', value: `${voter?.name || user.username} (<@${user.id}>)`, inline: false },
      { name: '시각', value: getKSTFull(), inline: true },
    ).setTimestamp());
});

// ─────────────────────────────────────────
// 인터랙션 처리
// ─────────────────────────────────────────
client.on('interactionCreate', async (interaction) => {

  // 버튼
  if (interaction.isButton() && interaction.customId.startsWith('addoption_')) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator))
      return interaction.reply({ content: '❌ 관리자만 항목을 추가할 수 있습니다.', ephemeral: true });

    const messageId = interaction.customId.replace('addoption_', '');
    const modal = new ModalBuilder().setCustomId(`modal_addoption_${messageId}`).setTitle('항목 추가');
    modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('option_name').setLabel('추가할 항목 이름')
        .setStyle(TextInputStyle.Short).setPlaceholder('예: 족발').setRequired(true).setMaxLength(50)
    ));
    return interaction.showModal(modal);
  }

  // 모달
  if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_addoption_')) {
    const messageId = interaction.customId.replace('modal_addoption_', '');
    const newOption = interaction.fields.getTextInputValue('option_name').trim();
    const active = loadActive();
    const pollData = active[messageId];
    if (!pollData) return interaction.reply({ content: '❌ 투표 데이터를 찾을 수 없습니다.', ephemeral: true });
    if (pollData.options.length >= 10) return interaction.reply({ content: '❌ 최대 10개까지만 추가할 수 있습니다.', ephemeral: true });

    const newIndex = pollData.options.length;
    pollData.options.push(newOption);
    pollData.votes[newIndex] = [];
    saveActive(active);

    try {
      const ch = await client.channels.fetch(pollData.channelId);
      const msg = await ch.messages.fetch(messageId);
      await msg.react(EMOJI_NUMBERS[newIndex]);
      await msg.edit({ embeds: [buildPollEmbed(pollData.question, pollData.options, pollData.votes, pollData.startedAt)], components: [buildActionRow(messageId, pollData.options.length)] });
      return interaction.reply({ content: `✅ **${newOption}** 항목이 추가되었습니다! (${EMOJI_NUMBERS[newIndex]})`, ephemeral: true });
    } catch (err) {
      return interaction.reply({ content: `❌ 오류: ${err.message}`, ephemeral: true });
    }
  }

  if (!interaction.isChatInputCommand()) return;
  const { commandName } = interaction;
  const guildId = interaction.guildId;

  // /addpoll
  if (commandName === 'addpoll') {
    const question = interaction.options.getString('question');
    const rawOptions = interaction.options.getString('options');
    const daysInput = interaction.options.getString('days');
    const channel = interaction.options.getChannel('channel') || interaction.channel;
    const options = rawOptions.split(',').map(o => o.trim()).filter(Boolean);
    if (options.length < 2) return interaction.reply({ content: '❌ 최소 2개 이상이어야 합니다.', ephemeral: true });
    if (options.length > 10) return interaction.reply({ content: '❌ 최대 10개까지 가능합니다.', ephemeral: true });

    const days = parseDays(daysInput);
    const id = db.addPoll(question, options, channel.id, guildId, days);
    const daysLabel = formatDays(days);

    // 현재 설정된 발송 시간 가져오기
    const config = db.getConfig(guildId);
    const schedHour = config.schedule_hour ?? 8;
    const schedMinute = config.schedule_minute ?? 0;
    const timeStr = `${schedHour}시 ${String(schedMinute).padStart(2,'0')}분`;

    return interaction.reply({
      embeds: [new EmbedBuilder().setTitle('✅ 투표가 예약되었습니다!').setColor(0x57F287)
        .addFields(
          { name: 'ID', value: `\`${id}\``, inline: true },
          { name: '채널', value: `<#${channel.id}>`, inline: true },
          { name: '전송 요일', value: daysLabel, inline: true },
          { name: '발송 시간', value: `매일 ${timeStr} (KST)`, inline: true },
          { name: '질문', value: question },
          { name: '항목', value: options.map((o, i) => `${OPTION_COLORS[i]} ${o}`).join('\n') },
        )],
      ephemeral: true,
    });
  }

  // /setschedule
  if (commandName === 'setschedule') {
    const hour = interaction.options.getInteger('hour');
    const minute = interaction.options.getInteger('minute') ?? 0;

    db.setConfig(guildId, 'schedule_hour', hour);
    db.setConfig(guildId, 'schedule_minute', minute);

    // 전체 서버 설정 중 가장 이른 시간으로 스케줄 업데이트
    // (봇이 여러 서버에 있으면 각 서버 시간에 맞게 전송)
    startSchedule(hour, minute);

    return interaction.reply({
      embeds: [new EmbedBuilder().setTitle('✅ 투표 발송 시간이 변경되었습니다!').setColor(0x57F287)
        .addFields({ name: '새 발송 시간', value: `매일 **${hour}시 ${String(minute).padStart(2,'0')}분** (KST)` })
        .setFooter({ text: '다음 발송부터 적용됩니다.' })],
      ephemeral: true,
    });
  }

  // /addlivepoll
  if (commandName === 'addlivepoll') {
    const sub = interaction.options.getSubcommand();
    if (sub === 'new') {
      const question = interaction.options.getString('question');
      const rawOptions = interaction.options.getString('options');
      const channel = interaction.options.getChannel('channel') || interaction.channel;
      const options = rawOptions.split(',').map(o => o.trim()).filter(Boolean);
      if (options.length < 2) return interaction.reply({ content: '❌ 최소 2개 이상이어야 합니다.', ephemeral: true });
      if (options.length > 10) return interaction.reply({ content: '❌ 최대 10개까지 가능합니다.', ephemeral: true });
      await interaction.reply({ content: `⏩ <#${channel.id}>에 투표를 올립니다...`, ephemeral: true });
      await sendPoll({ question, options: JSON.stringify(options), channel_id: channel.id, guild_id: guildId });
      return;
    }
    if (sub === 'addoption') {
      const messageId = interaction.options.getString('messageid');
      const newOption = interaction.options.getString('option');
      const active = loadActive();
      const pollData = active[messageId];
      if (!pollData) return interaction.reply({ content: '❌ 해당 ID의 투표를 찾을 수 없습니다.', ephemeral: true });
      if (pollData.options.length >= 10) return interaction.reply({ content: '❌ 최대 10개까지만 추가할 수 있습니다.', ephemeral: true });
      const newIndex = pollData.options.length;
      pollData.options.push(newOption);
      pollData.votes[newIndex] = [];
      saveActive(active);
      try {
        const ch = await client.channels.fetch(pollData.channelId);
        const msg = await ch.messages.fetch(messageId);
        await msg.react(EMOJI_NUMBERS[newIndex]);
        await msg.edit({ embeds: [buildPollEmbed(pollData.question, pollData.options, pollData.votes, pollData.startedAt)], components: [buildActionRow(messageId, pollData.options.length)] });
        return interaction.reply({ content: `✅ **${newOption}** 항목이 추가되었습니다! (${EMOJI_NUMBERS[newIndex]})`, ephemeral: true });
      } catch (err) { return interaction.reply({ content: `❌ 오류: ${err.message}`, ephemeral: true }); }
    }
  }

  // /setlogchannel
  if (commandName === 'setlogchannel') {
    const channel = interaction.options.getChannel('channel');
    db.setConfig(guildId, 'log_channel_id', channel.id);
    return interaction.reply({
      embeds: [new EmbedBuilder().setTitle('✅ 로그 채널 설정 완료!').setColor(0x57F287)
        .addFields({ name: '로그 채널', value: `<#${channel.id}>` }, { name: '기록 항목', value: '✅ 투표 참여\n❌ 투표 취소' })],
      ephemeral: true,
    });
  }

  // /listpolls
  if (commandName === 'listpolls') {
    const polls = db.getPollsByGuild(guildId);
    if (polls.length === 0) return interaction.reply({ content: '📭 이 서버에 예약된 투표가 없습니다.', ephemeral: true });
    const config = db.getConfig(guildId);
    const schedHour = config.schedule_hour ?? 8;
    const schedMinute = config.schedule_minute ?? 0;
    const embed = new EmbedBuilder()
      .setTitle(`📋 예약된 투표 목록 (총 ${polls.length}개)`)
      .setColor(0xFEE75C)
      .setFooter({ text: `발송 시간: 매일 ${schedHour}시 ${String(schedMinute).padStart(2,'0')}분 (KST)` });
    for (const poll of polls) {
      const options = JSON.parse(poll.options);
      embed.addFields({ name: `[ID: ${poll.id}] ${poll.question}`, value: `채널: <#${poll.channel_id}>\n요일: ${formatDays(poll.days)}\n항목: ${options.join(', ')}` });
    }
    return interaction.reply({ embeds: [embed], ephemeral: true });
  }

  // /deletepoll
  if (commandName === 'deletepoll') {
    const id = interaction.options.getInteger('id');
    const success = db.deletePoll(id, guildId);
    if (!success) return interaction.reply({ content: `❌ ID \`${id}\`에 해당하는 투표를 찾을 수 없습니다.`, ephemeral: true });
    return interaction.reply({ content: `🗑️ ID \`${id}\` 투표가 삭제되었습니다.`, ephemeral: true });
  }

  // /sendnow
  if (commandName === 'sendnow') {
    const polls = db.getPollsForToday().filter(p => p.guild_id === guildId);
    if (polls.length === 0) return interaction.reply({ content: '📭 오늘 예약된 투표가 없습니다.', ephemeral: true });
    await interaction.reply({ content: `⏩ 오늘 예약된 ${polls.length}개의 투표를 전송합니다...`, ephemeral: true });
    for (const poll of polls) await sendPoll(poll);
  }
});

// ─────────────────────────────────────────
// 봇 로그인
// ─────────────────────────────────────────
client.once('clientReady', async () => {
  console.log(`🤖 봇 로그인 완료: ${client.user.tag}`);

  // 저장된 스케줄 시간 로드 (기본 08:00)
  startSchedule(8, 0);

  const commands = [
    new SlashCommandBuilder()
      .setName('addpoll')
      .setDescription('자동 투표를 예약합니다 (관리자 전용)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addStringOption(opt => opt.setName('question').setDescription('투표 질문').setRequired(true))
      .addStringOption(opt => opt.setName('options').setDescription('항목 (쉼표 구분, 최대 10개) 예: A,B,C').setRequired(true))
      .addStringOption(opt => opt.setName('days').setDescription('요일 설정 (기본: 매일) 예: 평일 / 주말 / 월,수,금').setRequired(false))
      .addChannelOption(opt => opt.setName('channel').setDescription('투표 채널 (기본: 현재 채널)').setRequired(false)),

    new SlashCommandBuilder()
      .setName('setschedule')
      .setDescription('투표 자동 발송 시간을 변경합니다 (관리자 전용)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addIntegerOption(opt => opt.setName('hour').setDescription('시 (0~23)').setRequired(true).setMinValue(0).setMaxValue(23))
      .addIntegerOption(opt => opt.setName('minute').setDescription('분 (0~59, 기본: 0)').setRequired(false).setMinValue(0).setMaxValue(59)),

    new SlashCommandBuilder()
      .setName('addlivepoll')
      .setDescription('즉시 투표를 올리거나 진행 중인 투표에 항목을 추가합니다 (관리자 전용)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addSubcommand(sub => sub.setName('new').setDescription('새 투표를 지금 즉시 올립니다')
        .addStringOption(opt => opt.setName('question').setDescription('투표 질문').setRequired(true))
        .addStringOption(opt => opt.setName('options').setDescription('항목 (쉼표 구분) 예: A,B,C').setRequired(true))
        .addChannelOption(opt => opt.setName('channel').setDescription('올릴 채널 (기본: 현재 채널)').setRequired(false)))
      .addSubcommand(sub => sub.setName('addoption').setDescription('진행 중인 투표에 항목을 추가합니다')
        .addStringOption(opt => opt.setName('messageid').setDescription('투표 메시지 ID (우클릭 → ID 복사)').setRequired(true))
        .addStringOption(opt => opt.setName('option').setDescription('추가할 항목').setRequired(true))),

    new SlashCommandBuilder()
      .setName('setlogchannel')
      .setDescription('투표 로그 채널을 설정합니다 (관리자 전용)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addChannelOption(opt => opt.setName('channel').setDescription('로그를 받을 채널').setRequired(true)),

    new SlashCommandBuilder()
      .setName('listpolls')
      .setDescription('이 서버의 예약된 투표 목록을 확인합니다 (관리자 전용)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    new SlashCommandBuilder()
      .setName('deletepoll')
      .setDescription('예약된 투표를 삭제합니다 (관리자 전용)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addIntegerOption(opt => opt.setName('id').setDescription('삭제할 투표 ID').setRequired(true)),

    new SlashCommandBuilder()
      .setName('sendnow')
      .setDescription('오늘 예약된 투표를 즉시 전송합니다 (관리자 전용)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  ].map(cmd => cmd.toJSON());

  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  try {
    await rest.put(Routes.applicationCommands(client.user.id), { body: commands });
    console.log('✅ 슬래시 커맨드 등록 완료');
  } catch (err) { console.error('❌ 슬래시 커맨드 등록 실패:', err); }
});

client.login(process.env.DISCORD_TOKEN);
