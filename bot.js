require('dotenv').config();
const { Bot, session, InlineKeyboard } = require('grammy');
const fetch = require('node-fetch');
const db = require('./db');

const BOT_TOKEN = process.env.BOT_TOKEN;
const SITE_URL = process.env.SITE_URL || 'http://localhost:3000';

if (!BOT_TOKEN) {
  console.error('❌ BOT_TOKEN не указан в .env');
  process.exit(1);
}

const bot = new Bot(BOT_TOKEN);

// =====================================================
// Helpers
// =====================================================

async function getAvatarUrl(ctx) {
  try {
    const photos = await ctx.api.getUserProfilePhotos(ctx.from.id, { limit: 1 });
    if (photos.total_count > 0) {
      const fileId = photos.photos[0][photos.photos[0].length - 1].file_id;
      const file = await ctx.api.getFile(fileId);
      return `https://api.telegram.org/file/bot${BOT_TOKEN}/${file.file_path}`;
    }
  } catch (e) { /* ignore */ }
  return '';
}

function getPending(telegramId) {
  return db.prepare('SELECT * FROM pending_registrations WHERE telegram_id = ?').get(telegramId);
}

function setPending(telegramId, data) {
  db.prepare(`INSERT INTO pending_registrations (telegram_id, auth_token, step, username, display_name, tg_first_name, tg_username, avatar_url, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(telegram_id) DO UPDATE SET
                auth_token=excluded.auth_token, step=excluded.step, username=excluded.username,
                display_name=excluded.display_name, tg_first_name=excluded.tg_first_name,
                tg_username=excluded.tg_username, avatar_url=excluded.avatar_url`)
    .run(
      telegramId, data.auth_token, data.step,
      data.username || null, data.display_name || null,
      data.tg_first_name || null, data.tg_username || null,
      data.avatar_url || '', Date.now()
    );
}

function clearPending(telegramId) {
  db.prepare('DELETE FROM pending_registrations WHERE telegram_id = ?').run(telegramId);
}

async function completeAuth(ctx, user, authToken) {
  // Связываем токен с пользователем через серверный эндпоинт
  try {
    const r = await fetch(`${SITE_URL}/api/auth/bot-complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: BOT_TOKEN, init_token: authToken, user_id: user.id })
    });
    if (!r.ok) throw new Error('server error');
    const data = await r.json();

    const kb = new InlineKeyboard().url('🎬 Перейти на Reelogue', data.callback_url);
    await ctx.reply(
      `✅ Готово, ${user.display_name}!\n\n` +
      `Нажми кнопку ниже, чтобы войти на сайт. Ссылка действует *10 минут* и работает один раз.`,
      { parse_mode: 'Markdown', reply_markup: kb }
    );
  } catch (e) {
    console.error('completeAuth error', e);
    await ctx.reply('⚠️ Произошла ошибка связи с сервером. Попробуй ещё раз через /start');
  }
}

// =====================================================
// /start auth_TOKEN
// =====================================================

bot.command('start', async (ctx) => {
  const param = ctx.match;
  const telegramId = ctx.from.id;

  // Проверим, нет ли auth_TOKEN
  let authToken = null;
  if (param && param.startsWith('auth_')) {
    authToken = param.slice(5);
    // Проверяем валидность токена
    const row = db.prepare('SELECT * FROM auth_tokens WHERE token = ?').get(authToken);
    if (!row || row.expires_at < Date.now()) {
      await ctx.reply('⛔ Ссылка устарела или недействительна. Открой сайт и нажми «Войти через Telegram» ещё раз.');
      return;
    }
  }

  // Существующий пользователь
  const existing = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(telegramId);
  if (existing) {
    // Обновим аватар при каждом входе
    const avatar = await getAvatarUrl(ctx);
    if (avatar) db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(avatar, existing.id);

    if (authToken) {
      return completeAuth(ctx, existing, authToken);
    }
    await ctx.reply(
      `Привет, ${existing.display_name}! 🎬\n\n` +
      `Ты уже зарегистрирован в *Reelogue* как @${existing.username}.\n\n` +
      `Чтобы войти на сайт — открой ${SITE_URL} и нажми «Войти через Telegram».`,
      { parse_mode: 'Markdown' }
    );
    return;
  }

  // Новый пользователь — нужен токен для регистрации
  if (!authToken) {
    await ctx.reply(
      `🎬 Добро пожаловать в *Reelogue*!\n\n` +
      `Чтобы зарегистрироваться, открой сайт ${SITE_URL} и нажми «Войти через Telegram». ` +
      `Бот предложит пройти короткую регистрацию.`,
      { parse_mode: 'Markdown' }
    );
    return;
  }

  // Начинаем регистрацию
  const avatar = await getAvatarUrl(ctx);
  setPending(telegramId, {
    auth_token: authToken,
    step: 'username',
    tg_first_name: ctx.from.first_name || '',
    tg_username: ctx.from.username || '',
    avatar_url: avatar
  });

  await ctx.reply(
    `🎬 Добро пожаловать в *Reelogue* — твой персональный кинодневник.\n\n` +
    `Давай зарегистрируемся! Это займёт минуту.\n\n` +
    `*Шаг 1 из 2.* Придумай уникальное *имя пользователя* (логин).\n` +
    `Только латинские буквы, цифры и _ , от 3 до 20 символов.\n\n` +
    `Например: \`movie_lover\` или \`tarantino_fan\``,
    { parse_mode: 'Markdown' }
  );
});

// =====================================================
// Регистрация: текстовый ввод
// =====================================================

bot.on('message:text', async (ctx) => {
  const text = ctx.message.text.trim();
  if (text.startsWith('/')) return; // другие команды

  const telegramId = ctx.from.id;
  const pending = getPending(telegramId);

  if (!pending) {
    // Не в процессе регистрации
    const existing = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(telegramId);
    if (existing) {
      await ctx.reply(
        `Привет! 👋 Ты уже зарегистрирован как @${existing.username}.\n` +
        `Открой ${SITE_URL} чтобы войти.`
      );
    } else {
      await ctx.reply(`Открой сайт ${SITE_URL} и нажми «Войти через Telegram», чтобы начать.`);
    }
    return;
  }

  // Шаг 1: username
  if (pending.step === 'username') {
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(text)) {
      await ctx.reply('❌ Имя пользователя должно содержать 3–20 символов: латинские буквы, цифры и _\nПопробуй ещё раз:');
      return;
    }
    const exists = db.prepare('SELECT 1 FROM users WHERE username = ?').get(text.toLowerCase());
    if (exists) {
      await ctx.reply('❌ Это имя уже занято. Попробуй другое:');
      return;
    }
    setPending(telegramId, { ...pending, username: text.toLowerCase(), step: 'display_name' });
    await ctx.reply(
      `✅ Отлично! Логин: *${text.toLowerCase()}*\n\n` +
      `*Шаг 2 из 2.* Введи *отображаемое имя* — это твоё имя на сайте (можно с пробелами и эмодзи).\n` +
      `От 2 до 40 символов.\n\n` +
      `Например: _Иван Петров_ или _🎬 Movie Buff_`,
      { parse_mode: 'Markdown' }
    );
    return;
  }

  // Шаг 2: display_name
  if (pending.step === 'display_name') {
    if (text.length < 2 || text.length > 40) {
      await ctx.reply('❌ Отображаемое имя должно быть от 2 до 40 символов. Попробуй ещё раз:');
      return;
    }
    // Создаём пользователя
    const info = db.prepare(`INSERT INTO users (telegram_id, username, display_name, bio, avatar_url, created_at)
                             VALUES (?, ?, ?, '', ?, ?)`)
      .run(telegramId, pending.username, text, pending.avatar_url || '', Date.now());
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    const authToken = pending.auth_token;
    clearPending(telegramId);

    await ctx.reply(
      `🎉 *Регистрация завершена!*\n\n` +
      `👤 Логин: @${user.username}\n` +
      `🎭 Имя: ${user.display_name}\n\n` +
      `Сейчас отправлю ссылку для входа на сайт...`,
      { parse_mode: 'Markdown' }
    );
    await completeAuth(ctx, user, authToken);
    return;
  }
});

// =====================================================
// Команды
// =====================================================

bot.command('help', async (ctx) => {
  await ctx.reply(
    `🎬 *Reelogue Bot*\n\n` +
    `Бот используется для авторизации на сайте Reelogue — твоего персонального кинодневника.\n\n` +
    `*Как войти:*\n` +
    `1. Открой ${SITE_URL}\n` +
    `2. Нажми «Войти через Telegram»\n` +
    `3. Следуй инструкциям бота\n\n` +
    `*Команды:*\n` +
    `/start — начать\n` +
    `/help — помощь\n` +
    `/me — твой профиль`,
    { parse_mode: 'Markdown' }
  );
});

bot.command('me', async (ctx) => {
  const u = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(ctx.from.id);
  if (!u) {
    await ctx.reply('Ты ещё не зарегистрирован. Открой сайт и нажми «Войти через Telegram».');
    return;
  }
  await ctx.reply(
    `👤 *Твой профиль*\n\n` +
    `Логин: @${u.username}\n` +
    `Имя: ${u.display_name}\n` +
    `Профиль: ${SITE_URL}/u/${u.username}`,
    { parse_mode: 'Markdown' }
  );
});

bot.command('cancel', async (ctx) => {
  clearPending(ctx.from.id);
  await ctx.reply('❌ Регистрация отменена. Открой сайт и попробуй снова, когда будешь готов.');
});

// =====================================================
// Запуск
// =====================================================

bot.catch((err) => {
  console.error('Bot error:', err);
});

(async () => {
  const me = await bot.api.getMe();
  console.log(`🤖 Бот @${me.username} запущен`);

  // Сообщаем серверу имя бота (через файл)
  const fs = require('fs');
  fs.writeFileSync('.bot_username', me.username);

  bot.start();
})();
