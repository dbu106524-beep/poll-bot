require('dotenv').config();
const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const cron = require('node-cron');
const db = require('./database');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.MessageContent,
  ],
});

// 이모지 번호 목록
const EMOJI_NUMBERS = ['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟'];

// ─────────────────────────────────────────
// 슬래시 커맨드 등록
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
      opt.setName('id').setDescription('삭제할 투표 ID (/listpolls 에서 확인)').setRequired(true)),

  new SlashCommandBuilder()
    .setName('sendnow')
    .setDescription('예약된 투표를 지금 즉시 전송합니다 (관리자 전용)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
].map(cmd => cmd.toJSON());

// ─────────────────────────────────────────
// 투표 메시지 전송 함수
// ─────────────────────────────────────────
async function sendPoll(poll) {
  try {
    const channel = await client.channels.fetch(poll.channel_id);
    if (!channel) {
      console.error(`채널을 찾을 수 없습니다: ${poll.channel_id}`);
      return;
    }

    const options = JSON.parse(poll.options);
    const embed = new EmbedBuilder()
      .setTitle(`📊 ${poll.question}`)
      .setColor(0x5865F2)
      .setDescription(
        options.map((opt, i) => `${EMOJI_NUMBERS[i]} **${opt}**`).join('\n\n')
      )
      .setFooter({ text: '이모지를 클릭해서 투표하세요! • 자동 투표 봇' })
      .setTimestamp();

    const message = await channel.send({ embeds: [embed] });

    // 이모지 반응 추가
    for (let i = 0; i < options.length; i++) {
      await message.react(EMOJI_NUMBERS[i]);
    }

    console.log(`✅ 투표 전송 완료: "${poll.question}" → #${channel.name}`);
  } catch (err) {
    console.error(`❌ 투표 전송 실패 (ID: ${poll.id}):`, err.message);
  }
}

// ─────────────────────────────────────────
// 매일 오전 8시 스케줄러 (한국 시간 KST = UTC+9)
// ─────────────────────────────────────────
cron.schedule('0 8 * * *', async () => {
  console.log('⏰ 오전 8시 투표 자동 전송 시작...');
  const polls = db.getPolls();
  if (polls.length === 0) {
    console.log('📭 예약된 투표가 없습니다.');
    return;
  }
  for (const poll of polls) {
    await sendPoll(poll);
  }
}, { timezone: 'Asia/Seoul' });

// ─────────────────────────────────────────
// 슬래시 커맨드 처리
// ─────────────────────────────────────────
client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const { commandName } = interaction;

  // /addpoll
  if (commandName === 'addpoll') {
    const question = interaction.options.getString('question');
    const rawOptions = interaction.options.getString('options');
    const channel = interaction.options.getChannel('channel') || interaction.channel;

    const options = rawOptions.split(',').map(o => o.trim()).filter(Boolean);

    if (options.length < 2) {
      return interaction.reply({ content: '❌ 투표 항목은 최소 2개 이상이어야 합니다.', ephemeral: true });
    }
    if (options.length > 10) {
      return interaction.reply({ content: '❌ 투표 항목은 최대 10개까지 가능합니다.', ephemeral: true });
    }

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

  // /listpolls
  if (commandName === 'listpolls') {
    const polls = db.getPolls();

    if (polls.length === 0) {
      return interaction.reply({ content: '📭 예약된 투표가 없습니다.', ephemeral: true });
    }

    const embed = new EmbedBuilder()
      .setTitle(`📋 예약된 투표 목록 (총 ${polls.length}개)`)
      .setColor(0xFEE75C);

    for (const poll of polls) {
      const options = JSON.parse(poll.options);
      embed.addFields({
        name: `[ID: ${poll.id}] ${poll.question}`,
        value: `채널: <#${poll.channel_id}>\n항목: ${options.join(', ')}`,
      });
    }

    return interaction.reply({ embeds: [embed], ephemeral: true });
  }

  // /deletepoll
  if (commandName === 'deletepoll') {
    const id = interaction.options.getInteger('id');
    const success = db.deletePoll(id);

    if (!success) {
      return interaction.reply({ content: `❌ ID \`${id}\`에 해당하는 투표를 찾을 수 없습니다.`, ephemeral: true });
    }

    return interaction.reply({ content: `🗑️ ID \`${id}\` 투표가 삭제되었습니다.`, ephemeral: true });
  }

  // /sendnow
  if (commandName === 'sendnow') {
    const polls = db.getPolls();

    if (polls.length === 0) {
      return interaction.reply({ content: '📭 예약된 투표가 없습니다.', ephemeral: true });
    }

    await interaction.reply({ content: `⏩ ${polls.length}개의 투표를 즉시 전송합니다...`, ephemeral: true });

    for (const poll of polls) {
      await sendPoll(poll);
    }
  }
});

// ─────────────────────────────────────────
// 봇 로그인 및 커맨드 등록
// ─────────────────────────────────────────
client.once('ready', async () => {
  console.log(`🤖 봇 로그인 완료: ${client.user.tag}`);
  console.log(`⏰ 매일 오전 8시(KST) 자동 투표 활성화`);

  // 슬래시 커맨드 등록
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  try {
    await rest.put(
      Routes.applicationCommands(client.user.id),
      { body: commands }
    );
    console.log('✅ 슬래시 커맨드 등록 완료');
  } catch (err) {
    console.error('❌ 슬래시 커맨드 등록 실패:', err);
  }
});

client.login(process.env.DISCORD_TOKEN);
