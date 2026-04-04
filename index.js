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
// 서버 닉네임 가져오기
// ─────────────────────────────────────────
async function getDisplayName(guild, userId) {
  try {
    const member = await guild.members.fetch(userId);
    return member.nickname || member.user.globalName || member.user.username;
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────
// KST 시간 포맷
// ─────────────────────────────────────────
function getKSTTime() {
  return new Date().toLocaleTimeString('ko-KR', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getKSTFull() {
  return new Date().toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

// ─────────────────────────────────────────
// 투표 임베드 생성
// ─────────────────────────────────────────
function buildPollEmbed(question, options, votes, startedAt) {
  const fields = options.map((opt, i) => {
    const emoji = EMOJI_NUMBERS[i];
    const voters = votes[i] || [];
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
// 로그 채널에 메시지 전송
// ─────────────────────────────────────────
async function sendLog(guildId, embed) {
  try {
    const config = db.getConfig(guildId);
    if (!config.log_channel_id) return;
    const channel = await client.channels.fetch(config.log_channel_id);
    if (channel) await channel.send({ embeds: [embed] });
  } catch (err) {
    console.error('로그 전송 실패:', err.message);
  }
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

    for (let i = 0; i < options.length; i++) {
      await message.react(EMOJI_NUMBERS[i]);
    }

    const active = loadActive();
    active[message.id] = {
      question: poll.question,
      options,
      votes,
      channelId: channel.id,
      guildId: channel.guild?.id || poll.guild_id,
      startedAt,
    };
    saveActive(active);

    console.log(`✅ 투표 전송 완료: "${poll.question}"`);
  } catch (err) {
    console.error(`❌ 투표 전송 실패:`, err.message);
  }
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

  // 같은 항목 중복 방지
  const already = (pollData.votes[emojiIndex] || []).some(v => v.userId === user.id);
  if (already) return;

  // 서버 닉네임
  let displayName = user.username;
  try {
    const guild = client.guilds.cache.get(pollData.guildId);
    if (guild) {
      const name = await getDisplayName(guild, user.id);
      if (name) displayName = name;
    }
  } catch {}

  const timeStr = getKSTTime();
  const fullTime = getKSTFull();

  if (!pollData.votes[emojiIndex]) pollData.votes[emojiIndex] = [];
  pollData.votes[emojiIndex].push({
    userId: user.id,
    name: displayName,
    time: timeStr,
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

  // 로그 전송
  const optionName = pollData.options[emojiIndex];
  const logEmbed = new EmbedBuilder()
    .setColor(0x57F287)
    .setTitle('✅ 투표 참여')
    .addFields(
      { name: '투표', value: pollData.question, inline: true },
      { name: '항목', value: `${EMOJI_NUMBERS[emojiIndex]} ${optionName}`, inline: true },
      { name: '참여자', value: `${displayName} (<@${user.id}>)`, inline: false },
      { name: '시각', value: fullTime, inline: true },
    )
    .setTimestamp();

  await sendLog(pollData.guildId, logEmbed);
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

  // 취소한 유저 정보 찾기
  const voter = (pollData.votes[emojiIndex] || []).find(v => v.userId === user.id);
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

  // 로그 전송
  const optionName = pollData.options[emojiIndex];
  const fullTime = getKSTFull();
  const displayName = voter?.name || user.username;

  const logEmbed = new EmbedBuilder()
    .setColor(0xED4245)
    .setTitle('❌ 투표 취소')
    .addFields(
      { name: '투표', value: pollData.question, inline: true },
      { name: '항목', value: `${EMOJI_NUMBERS[emojiIndex]} ${optionName}`, inline: true },
      { name: '취소한 사람', value: `${displayName} (<@${user.id}>)`, inline: false },
      { name: '시각', value: fullTime, inline: true },
    )
    .setTimestamp();

  await sendLog(pollData.guildId, logEmbed);
});

// ─────────────────────────────────────────
// 슬래시 커맨드
// ─────────────────────────────────────────
const commands = [
  new SlashCommandBuilder()
    .setName('addpoll')
    .setDescription('매일 오전 8시 자동 투표를 예약합니다 (관리자 전용)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(opt =>
      opt.setName('question').setDescription('투표 질문').setRequired(true))
    .addStringOption(opt =>
      opt.setName('options').setDescription('항목 (쉼표로 구분, 최대 10개) 예: A,B,C').setRequired(true))
    .addChannelOption(opt =>
      opt.setName('channel').setDescription('투표 채널 (기본: 현재 채널)').setRequired(false)),

  new SlashCommandBuilder()
    .setName('addlivepoll')
    .setDescription('실시간으로 새 투표를 즉시 올리거나, 진행 중인 투표에 항목을 추가합니다 (관리자 전용)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sub =>
      sub.setName('new')
        .setDescription('새 투표를 지금 즉시 이 채널에 올립니다')
        .addStringOption(opt =>
          opt.setName('question').setDescription('투표 질문').setRequired(true))
        .addStringOption(opt =>
          opt.setName('options').setDescription('항목 (쉼표로 구분, 최대 10개) 예: A,B,C').setRequired(true))
        .addChannelOption(opt =>
          opt.setName('channel').setDescription('올릴 채널 (기본: 현재 채널)').setRequired(false))
    )
    .addSubcommand(sub =>
      sub.setName('addoption')
        .setDescription('진행 중인 투표에 항목을 추가합니다')
        .addStringOption(opt =>
          opt.setName('messageid').setDescription('투표 메시지 ID (메시지 우클릭 → ID 복사)').setRequired(true))
        .addStringOption(opt =>
          opt.setName('option').setDescription('추가할 항목 이름').setRequired(true))
    ),

  new SlashCommandBuilder()
    .setName('setlogchannel')
    .setDescription('투표 로그를 받을 관리자 채널을 설정합니다 (관리자 전용)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption(opt =>
      opt.setName('channel').setDescription('로그를 받을 채널').setRequired(true)),

  new SlashCommandBuilder()
    .setName('listpolls')
    .setDescription('이 서버의 예약된 투표 목록을 확인합니다 (관리자 전용)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName('deletepoll')
    .setDescription('예약된 투표를 삭제합니다 (관리자 전용)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addIntegerOption(opt =>
      opt.setName('id').setDescription('삭제할 투표 ID').setRequired(true)),

  new SlashCommandBuilder()
    .setName('sendnow')
    .setDescription('이 서버의 예약된 투표를 지금 즉시 전송합니다 (관리자 전용)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
].map(cmd => cmd.toJSON());

// ─────────────────────────────────────────
// 커맨드 처리
// ─────────────────────────────────────────
client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const { commandName } = interaction;
  const guildId = interaction.guildId;

  // /addpoll
  if (commandName === 'addpoll') {
    const question = interaction.options.getString('question');
    const rawOptions = interaction.options.getString('options');
    const channel = interaction.options.getChannel('channel') || interaction.channel;
    const options = rawOptions.split(',').map(o => o.trim()).filter(Boolean);

    if (options.length < 2) return interaction.reply({ content: '❌ 투표 항목은 최소 2개 이상이어야 합니다.', ephemeral: true });
    if (options.length > 10) return interaction.reply({ content: '❌ 투표 항목은 최대 10개까지 가능합니다.', ephemeral: true });

    const id = db.addPoll(question, options, channel.id, guildId);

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

  // /addlivepoll
  if (commandName === 'addlivepoll') {
    const sub = interaction.options.getSubcommand();

    // 새 투표 즉시 올리기
    if (sub === 'new') {
      const question = interaction.options.getString('question');
      const rawOptions = interaction.options.getString('options');
      const channel = interaction.options.getChannel('channel') || interaction.channel;
      const options = rawOptions.split(',').map(o => o.trim()).filter(Boolean);

      if (options.length < 2) return interaction.reply({ content: '❌ 투표 항목은 최소 2개 이상이어야 합니다.', ephemeral: true });
      if (options.length > 10) return interaction.reply({ content: '❌ 투표 항목은 최대 10개까지 가능합니다.', ephemeral: true });

      await interaction.reply({ content: `⏩ <#${channel.id}>에 투표를 올립니다...`, ephemeral: true });

      const fakePoll = { question, options: JSON.stringify(options), channel_id: channel.id, guild_id: guildId };
      await sendPoll(fakePoll);
      return;
    }

    // 진행 중인 투표에 항목 추가
    if (sub === 'addoption') {
      const messageId = interaction.options.getString('messageid');
      const newOption = interaction.options.getString('option');

      const active = loadActive();
      const pollData = active[messageId];

      if (!pollData) {
        return interaction.reply({ content: '❌ 해당 메시지 ID의 진행 중인 투표를 찾을 수 없습니다.\n메시지 우클릭 → **ID 복사** 로 가져오세요.', ephemeral: true });
      }
      if (pollData.options.length >= 10) {
        return interaction.reply({ content: '❌ 투표 항목은 최대 10개까지만 추가할 수 있습니다.', ephemeral: true });
      }

      const newIndex = pollData.options.length;
      pollData.options.push(newOption);
      pollData.votes[newIndex] = [];
      saveActive(active);

      try {
        const channel = await client.channels.fetch(pollData.channelId);
        const msg = await channel.messages.fetch(messageId);
        await msg.react(EMOJI_NUMBERS[newIndex]);
        const embed = buildPollEmbed(pollData.question, pollData.options, pollData.votes, pollData.startedAt);
        await msg.edit({ embeds: [embed] });
        return interaction.reply({ content: `✅ **${newOption}** 항목이 추가되었습니다! (${EMOJI_NUMBERS[newIndex]})`, ephemeral: true });
      } catch (err) {
        return interaction.reply({ content: `❌ 오류: ${err.message}`, ephemeral: true });
      }
    }
  }

  // /setlogchannel
  if (commandName === 'setlogchannel') {
    const channel = interaction.options.getChannel('channel');
    db.setConfig(guildId, 'log_channel_id', channel.id);

    const embed = new EmbedBuilder()
      .setTitle('✅ 로그 채널이 설정되었습니다!')
      .setColor(0x57F287)
      .addFields(
        { name: '로그 채널', value: `<#${channel.id}>` },
        { name: '기록 항목', value: '✅ 투표 참여 (누가, 어떤 항목, 몇 시)\n❌ 투표 취소 (누가, 어떤 항목, 몇 시)' },
      );

    return interaction.reply({ embeds: [embed], ephemeral: true });
  }

  // /listpolls
  if (commandName === 'listpolls') {
    const polls = db.getPollsByGuild(guildId);
    if (polls.length === 0) return interaction.reply({ content: '📭 이 서버에 예약된 투표가 없습니다.', ephemeral: true });

    const embed = new EmbedBuilder()
      .setTitle(`📋 예약된 투표 목록 (총 ${polls.length}개)`)
      .setColor(0xFEE75C);

    for (const poll of polls) {
      const options = JSON.parse(poll.options);
      embed.addFields({ name: `[ID: ${poll.id}] ${poll.question}`, value: `채널: <#${poll.channel_id}>\n항목: ${options.join(', ')}` });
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
    const polls = db.getPollsByGuild(guildId);
    if (polls.length === 0) return interaction.reply({ content: '📭 이 서버에 예약된 투표가 없습니다.', ephemeral: true });
    await interaction.reply({ content: `⏩ ${polls.length}개의 투표를 즉시 전송합니다...`, ephemeral: true });
    for (const poll of polls) await sendPoll(poll);
  }
});

// ─────────────────────────────────────────
// 매일 오전 8시
// ─────────────────────────────────────────
cron.schedule('0 8 * * *', async () => {
  console.log('⏰ 오전 8시 투표 자동 전송 시작...');
  const polls = db.getAllPolls();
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
