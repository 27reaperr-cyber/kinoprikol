require('dotenv').config();
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const cookieParser = require('cookie-parser');
const fetch = require('node-fetch');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const SITE_URL = process.env.SITE_URL || `http://localhost:${PORT}`;
const TMDB_API_KEY = process.env.TMDB_API_KEY;
const BOT_USERNAME_CACHE = { name: null };

app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'site')));

// --- Helpers ---
function genToken() {
  return crypto.randomBytes(24).toString('hex');
}

function getUserBySession(req) {
  const sid = req.cookies.sid;
  if (!sid) return null;
  const sess = db.prepare('SELECT * FROM sessions WHERE sid = ? AND expires_at > ?').get(sid, Date.now());
  if (!sess) return null;
  return db.prepare('SELECT * FROM users WHERE id = ?').get(sess.user_id);
}

function requireAuth(req, res, next) {
  const user = getUserBySession(req);
  if (!user) return res.status(401).json({ error: 'unauthorized' });
  req.user = user;
  next();
}

async function tmdb(endpoint, params = {}) {
  const url = new URL(`https://api.themoviedb.org/3${endpoint}`);
  url.searchParams.set('api_key', TMDB_API_KEY);
  url.searchParams.set('language', 'ru-RU');
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) url.searchParams.set(k, v);
  }
  const r = await fetch(url.toString());
  if (!r.ok) throw new Error('TMDB error: ' + r.status);
  return r.json();
}

function addActivity(user_id, action, data = {}) {
  db.prepare(`INSERT INTO activity (user_id, action, media_type, media_id, title, poster_path, extra, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    user_id, action,
    data.media_type || null, data.media_id || null,
    data.title || null, data.poster_path || null,
    data.extra ? JSON.stringify(data.extra) : null,
    Date.now()
  );
}

// =====================================================
// AUTH ENDPOINTS
// =====================================================

// Шаг 1: сайт запрашивает токен для запуска бота
app.post('/api/auth/init', (req, res) => {
  const token = genToken();
  const now = Date.now();
  db.prepare(`INSERT INTO auth_tokens (token, user_id, kind, created_at, expires_at)
              VALUES (?, NULL, 'init', ?, ?)`).run(token, now, now + 10 * 60 * 1000);

  const botName = BOT_USERNAME_CACHE.name || process.env.BOT_USERNAME || 'your_bot';
  res.json({
    token,
    bot_url: `https://t.me/${botName}?start=auth_${token}`,
    bot_username: botName
  });
});

// Шаг 2: сайт периодически проверяет, авторизовался ли пользователь через бота
app.get('/api/auth/status', (req, res) => {
  const { token } = req.query;
  if (!token) return res.status(400).json({ error: 'no token' });
  const row = db.prepare('SELECT * FROM auth_tokens WHERE token = ?').get(token);
  if (!row) return res.json({ status: 'expired' });
  if (row.expires_at < Date.now()) return res.json({ status: 'expired' });
  if (row.kind === 'callback' && row.user_id) {
    return res.json({ status: 'ready', callback_url: `${SITE_URL}/auth/callback?token=${token}` });
  }
  res.json({ status: 'pending' });
});

// Шаг 3: бот вызывает этот эндпоинт, чтобы пометить токен как готовый и связать с пользователем
app.post('/api/auth/bot-complete', (req, res) => {
  const { secret, init_token, user_id } = req.body || {};
  if (secret !== process.env.BOT_TOKEN) return res.status(403).json({ error: 'forbidden' });
  const row = db.prepare('SELECT * FROM auth_tokens WHERE token = ?').get(init_token);
  if (!row) return res.status(404).json({ error: 'token not found' });
  // обновляем токен: теперь это callback-токен, действительный 10 минут
  const newExpires = Date.now() + 10 * 60 * 1000;
  db.prepare(`UPDATE auth_tokens SET kind='callback', user_id=?, expires_at=? WHERE token=?`)
    .run(user_id, newExpires, init_token);
  res.json({ ok: true, callback_url: `${SITE_URL}/auth/callback?token=${init_token}` });
});

// Шаг 4: пользователь переходит по callback-ссылке и получает сессию
app.get('/auth/callback', (req, res) => {
  const { token } = req.query;
  if (!token) return res.redirect('/login.html?error=notoken');
  const row = db.prepare('SELECT * FROM auth_tokens WHERE token = ?').get(token);
  if (!row || row.expires_at < Date.now() || row.used === 1 || row.kind !== 'callback') {
    return res.redirect('/login.html?error=expired');
  }
  // создаём сессию
  const sid = genToken();
  const exp = Date.now() + 30 * 24 * 60 * 60 * 1000;
  db.prepare('INSERT INTO sessions (sid, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(sid, row.user_id, Date.now(), exp);
  // удаляем использованный токен
  db.prepare('DELETE FROM auth_tokens WHERE token = ?').run(token);
  res.cookie('sid', sid, { httpOnly: true, maxAge: 30 * 24 * 60 * 60 * 1000, sameSite: 'lax' });
  res.redirect('/');
});

app.post('/api/auth/logout', (req, res) => {
  const sid = req.cookies.sid;
  if (sid) db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
  res.clearCookie('sid');
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  const user = getUserBySession(req);
  if (!user) return res.json({ authenticated: false });
  res.json({ authenticated: true, user });
});

// =====================================================
// TMDB PROXY
// =====================================================

app.get('/api/tmdb/popular', async (req, res) => {
  try {
    const [movies, tv] = await Promise.all([
      tmdb('/movie/popular', { page: req.query.page || 1 }),
      tmdb('/tv/popular', { page: req.query.page || 1 })
    ]);
    res.json({ movies: movies.results, tv: tv.results });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/tmdb/trending', async (req, res) => {
  try {
    const data = await tmdb('/trending/all/week');
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/tmdb/search', async (req, res) => {
  try {
    const q = req.query.q;
    if (!q) return res.json({ results: [] });
    const data = await tmdb('/search/multi', { query: q, include_adult: false });
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/tmdb/random', async (req, res) => {
  try {
    const page = Math.floor(Math.random() * 20) + 1;
    const data = await tmdb('/movie/popular', { page });
    const item = data.results[Math.floor(Math.random() * data.results.length)];
    res.json({ media_type: 'movie', id: item.id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/tmdb/:type/:id', async (req, res) => {
  try {
    const { type, id } = req.params;
    if (!['movie', 'tv'].includes(type)) return res.status(400).json({ error: 'bad type' });
    const [details, videos, credits] = await Promise.all([
      tmdb(`/${type}/${id}`),
      tmdb(`/${type}/${id}/videos`),
      tmdb(`/${type}/${id}/credits`)
    ]);
    const trailer = (videos.results || []).find(v => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'));
    res.json({ ...details, media_type: type, trailer, cast: (credits.cast || []).slice(0, 10) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// =====================================================
// RATINGS / REVIEWS / COMMENTS
// =====================================================

app.get('/api/media/:type/:id/info', (req, res) => {
  const { type, id } = req.params;
  const ratings = db.prepare('SELECT AVG(rating) avg, COUNT(*) cnt FROM ratings WHERE media_type = ? AND media_id = ?').get(type, Number(id));
  const reviews = db.prepare(`
    SELECT r.*, u.username, u.display_name, u.avatar_url,
      (SELECT rating FROM ratings WHERE user_id = r.user_id AND media_type = r.media_type AND media_id = r.media_id) AS user_rating
    FROM reviews r JOIN users u ON u.id = r.user_id
    WHERE r.media_type = ? AND r.media_id = ?
    ORDER BY r.created_at DESC
  `).all(type, Number(id));
  let userRating = null, userInList = null;
  const user = getUserBySession(req);
  if (user) {
    const r = db.prepare('SELECT rating FROM ratings WHERE user_id=? AND media_type=? AND media_id=?').get(user.id, type, Number(id));
    userRating = r ? r.rating : null;
    const wl = db.prepare('SELECT status FROM watch_lists WHERE user_id=? AND media_type=? AND media_id=?').get(user.id, type, Number(id));
    userInList = wl ? wl.status : null;
  }
  res.json({
    avg_rating: ratings.avg,
    rating_count: ratings.cnt,
    reviews,
    user_rating: userRating,
    user_list_status: userInList
  });
});

app.post('/api/media/:type/:id/rate', requireAuth, (req, res) => {
  const { type, id } = req.params;
  const { rating, title, poster_path } = req.body;
  if (typeof rating !== 'number' || rating < 0.5 || rating > 10) return res.status(400).json({ error: 'bad rating' });
  db.prepare(`INSERT INTO ratings (user_id, media_type, media_id, rating, created_at)
              VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(user_id, media_type, media_id) DO UPDATE SET rating=excluded.rating, created_at=excluded.created_at`)
    .run(req.user.id, type, Number(id), rating, Date.now());
  addActivity(req.user.id, 'rated', { media_type: type, media_id: Number(id), title, poster_path, extra: { rating } });
  res.json({ ok: true });
});

app.delete('/api/media/:type/:id/rate', requireAuth, (req, res) => {
  const { type, id } = req.params;
  db.prepare('DELETE FROM ratings WHERE user_id=? AND media_type=? AND media_id=?').run(req.user.id, type, Number(id));
  res.json({ ok: true });
});

app.post('/api/media/:type/:id/review', requireAuth, (req, res) => {
  const { type, id } = req.params;
  const { text, title, poster_path } = req.body;
  if (!text || text.length < 3) return res.status(400).json({ error: 'bad text' });
  const info = db.prepare(`INSERT INTO reviews (user_id, media_type, media_id, text, created_at)
                           VALUES (?, ?, ?, ?, ?)`).run(req.user.id, type, Number(id), text, Date.now());
  addActivity(req.user.id, 'reviewed', { media_type: type, media_id: Number(id), title, poster_path });
  res.json({ ok: true, id: info.lastInsertRowid });
});

app.delete('/api/review/:id', requireAuth, (req, res) => {
  const r = db.prepare('SELECT * FROM reviews WHERE id = ?').get(req.params.id);
  if (!r || r.user_id !== req.user.id) return res.status(403).json({ error: 'forbidden' });
  db.prepare('DELETE FROM reviews WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/api/review/:id/comments', (req, res) => {
  const list = db.prepare(`SELECT c.*, u.username, u.display_name, u.avatar_url
                           FROM comments c JOIN users u ON u.id = c.user_id
                           WHERE c.review_id = ? ORDER BY c.created_at ASC`).all(req.params.id);
  res.json(list);
});

app.post('/api/review/:id/comment', requireAuth, (req, res) => {
  const { text } = req.body;
  if (!text || text.length < 1) return res.status(400).json({ error: 'bad text' });
  db.prepare('INSERT INTO comments (review_id, user_id, text, created_at) VALUES (?, ?, ?, ?)')
    .run(req.params.id, req.user.id, text, Date.now());
  res.json({ ok: true });
});

// =====================================================
// WATCH LISTS
// =====================================================

app.post('/api/list/set', requireAuth, (req, res) => {
  const { media_type, media_id, status, title, poster_path } = req.body;
  if (!['watching', 'watched', 'want'].includes(status)) return res.status(400).json({ error: 'bad status' });
  if (!['movie', 'tv'].includes(media_type)) return res.status(400).json({ error: 'bad type' });
  db.prepare(`INSERT INTO watch_lists (user_id, media_type, media_id, status, title, poster_path, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(user_id, media_type, media_id) DO UPDATE SET status=excluded.status, title=excluded.title, poster_path=excluded.poster_path`)
    .run(req.user.id, media_type, media_id, status, title || null, poster_path || null, Date.now());
  addActivity(req.user.id, 'list_' + status, { media_type, media_id, title, poster_path });
  res.json({ ok: true });
});

app.delete('/api/list/:type/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM watch_lists WHERE user_id=? AND media_type=? AND media_id=?').run(req.user.id, req.params.type, req.params.id);
  res.json({ ok: true });
});

app.get('/api/list/:status', requireAuth, (req, res) => {
  const list = db.prepare('SELECT * FROM watch_lists WHERE user_id = ? AND status = ? ORDER BY created_at DESC').all(req.user.id, req.params.status);
  res.json(list);
});

// =====================================================
// FAVORITES (4 любимых фильма)
// =====================================================

app.get('/api/favorites/:username', (req, res) => {
  const u = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!u) return res.json([]);
  const list = db.prepare('SELECT * FROM favorites WHERE user_id = ? ORDER BY position ASC').all(u.id);
  res.json(list);
});

app.post('/api/favorites', requireAuth, (req, res) => {
  const { position, media_type, media_id, title, poster_path } = req.body;
  if (position < 1 || position > 4) return res.status(400).json({ error: 'bad position' });
  db.prepare(`INSERT INTO favorites (user_id, position, media_type, media_id, title, poster_path)
              VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(user_id, position) DO UPDATE SET media_type=excluded.media_type, media_id=excluded.media_id, title=excluded.title, poster_path=excluded.poster_path`)
    .run(req.user.id, position, media_type, media_id, title || null, poster_path || null);
  res.json({ ok: true });
});

app.delete('/api/favorites/:position', requireAuth, (req, res) => {
  db.prepare('DELETE FROM favorites WHERE user_id = ? AND position = ?').run(req.user.id, req.params.position);
  res.json({ ok: true });
});

// =====================================================
// CUSTOM LISTS
// =====================================================

app.get('/api/lists', requireAuth, (req, res) => {
  const lists = db.prepare(`SELECT cl.*, (SELECT COUNT(*) FROM custom_list_items WHERE list_id = cl.id) AS items_count
                            FROM custom_lists cl WHERE user_id = ? ORDER BY created_at DESC`).all(req.user.id);
  res.json(lists);
});

app.get('/api/lists/user/:username', (req, res) => {
  const u = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!u) return res.json([]);
  const lists = db.prepare(`SELECT cl.*, (SELECT COUNT(*) FROM custom_list_items WHERE list_id = cl.id) AS items_count
                            FROM custom_lists cl WHERE user_id = ? ORDER BY created_at DESC`).all(u.id);
  res.json(lists);
});

app.post('/api/lists', requireAuth, (req, res) => {
  const { name, description } = req.body;
  if (!name) return res.status(400).json({ error: 'no name' });
  const info = db.prepare('INSERT INTO custom_lists (user_id, name, description, created_at) VALUES (?, ?, ?, ?)')
    .run(req.user.id, name, description || '', Date.now());
  res.json({ ok: true, id: info.lastInsertRowid });
});

app.delete('/api/lists/:id', requireAuth, (req, res) => {
  const l = db.prepare('SELECT * FROM custom_lists WHERE id = ?').get(req.params.id);
  if (!l || l.user_id !== req.user.id) return res.status(403).json({ error: 'forbidden' });
  db.prepare('DELETE FROM custom_lists WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/api/lists/:id/items', (req, res) => {
  const list = db.prepare('SELECT cl.*, u.username, u.display_name FROM custom_lists cl JOIN users u ON u.id = cl.user_id WHERE cl.id = ?').get(req.params.id);
  if (!list) return res.status(404).json({ error: 'not found' });
  const items = db.prepare('SELECT * FROM custom_list_items WHERE list_id = ? ORDER BY added_at DESC').all(req.params.id);
  res.json({ list, items });
});

app.post('/api/lists/:id/items', requireAuth, (req, res) => {
  const l = db.prepare('SELECT * FROM custom_lists WHERE id = ?').get(req.params.id);
  if (!l || l.user_id !== req.user.id) return res.status(403).json({ error: 'forbidden' });
  const { media_type, media_id, title, poster_path } = req.body;
  db.prepare(`INSERT OR IGNORE INTO custom_list_items (list_id, media_type, media_id, title, poster_path, added_at)
              VALUES (?, ?, ?, ?, ?, ?)`).run(req.params.id, media_type, media_id, title, poster_path, Date.now());
  res.json({ ok: true });
});

app.delete('/api/lists/:id/items/:itemId', requireAuth, (req, res) => {
  const l = db.prepare('SELECT * FROM custom_lists WHERE id = ?').get(req.params.id);
  if (!l || l.user_id !== req.user.id) return res.status(403).json({ error: 'forbidden' });
  db.prepare('DELETE FROM custom_list_items WHERE id = ? AND list_id = ?').run(req.params.itemId, req.params.id);
  res.json({ ok: true });
});

// =====================================================
// USERS / PROFILE / FOLLOWS
// =====================================================

app.get('/api/user/:username', (req, res) => {
  const u = db.prepare('SELECT id, username, display_name, bio, avatar_url, created_at FROM users WHERE username = ?').get(req.params.username);
  if (!u) return res.status(404).json({ error: 'not found' });
  const stats = {
    watched: db.prepare("SELECT COUNT(*) c FROM watch_lists WHERE user_id=? AND status='watched'").get(u.id).c,
    watching: db.prepare("SELECT COUNT(*) c FROM watch_lists WHERE user_id=? AND status='watching'").get(u.id).c,
    want: db.prepare("SELECT COUNT(*) c FROM watch_lists WHERE user_id=? AND status='want'").get(u.id).c,
    reviews: db.prepare('SELECT COUNT(*) c FROM reviews WHERE user_id=?').get(u.id).c,
    ratings: db.prepare('SELECT COUNT(*) c FROM ratings WHERE user_id=?').get(u.id).c,
    followers: db.prepare('SELECT COUNT(*) c FROM follows WHERE following_id=?').get(u.id).c,
    following: db.prepare('SELECT COUNT(*) c FROM follows WHERE follower_id=?').get(u.id).c,
    avg_rating: db.prepare('SELECT AVG(rating) a FROM ratings WHERE user_id=?').get(u.id).a
  };
  const me = getUserBySession(req);
  let is_following = false, is_me = false;
  if (me) {
    is_me = me.id === u.id;
    if (!is_me) {
      is_following = !!db.prepare('SELECT 1 FROM follows WHERE follower_id=? AND following_id=?').get(me.id, u.id);
    }
  }
  res.json({ user: u, stats, is_following, is_me });
});

app.post('/api/profile', requireAuth, (req, res) => {
  const { bio, display_name } = req.body;
  if (display_name) {
    db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(display_name.slice(0, 60), req.user.id);
  }
  if (bio !== undefined) {
    db.prepare('UPDATE users SET bio = ? WHERE id = ?').run(String(bio).slice(0, 500), req.user.id);
  }
  res.json({ ok: true });
});

app.get('/api/user/:username/diary', (req, res) => {
  const u = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!u) return res.json([]);
  const entries = db.prepare(`
    SELECT a.*, (SELECT rating FROM ratings WHERE user_id=a.user_id AND media_type=a.media_type AND media_id=a.media_id) AS rating
    FROM activity a
    WHERE a.user_id = ? AND a.action IN ('rated','reviewed','list_watched')
    ORDER BY a.created_at DESC LIMIT 100
  `).all(u.id);
  res.json(entries);
});

app.get('/api/user/:username/reviews', (req, res) => {
  const u = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!u) return res.json([]);
  const list = db.prepare(`SELECT r.*,
    (SELECT rating FROM ratings WHERE user_id=r.user_id AND media_type=r.media_type AND media_id=r.media_id) AS rating
    FROM reviews r WHERE r.user_id = ? ORDER BY r.created_at DESC`).all(u.id);
  res.json(list);
});

app.post('/api/follow/:username', requireAuth, (req, res) => {
  const u = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!u || u.id === req.user.id) return res.status(400).json({ error: 'bad target' });
  db.prepare('INSERT OR IGNORE INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)')
    .run(req.user.id, u.id, Date.now());
  res.json({ ok: true });
});

app.delete('/api/follow/:username', requireAuth, (req, res) => {
  const u = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!u) return res.status(404).json({ error: 'not found' });
  db.prepare('DELETE FROM follows WHERE follower_id=? AND following_id=?').run(req.user.id, u.id);
  res.json({ ok: true });
});

app.get('/api/user/:username/follows', (req, res) => {
  const u = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!u) return res.json({ followers: [], following: [] });
  const followers = db.prepare(`SELECT u.username, u.display_name, u.avatar_url FROM follows f
                                JOIN users u ON u.id = f.follower_id WHERE f.following_id = ?`).all(u.id);
  const following = db.prepare(`SELECT u.username, u.display_name, u.avatar_url FROM follows f
                                JOIN users u ON u.id = f.following_id WHERE f.follower_id = ?`).all(u.id);
  res.json({ followers, following });
});

// =====================================================
// ACTIVITY FEED
// =====================================================

app.get('/api/feed', requireAuth, (req, res) => {
  const list = db.prepare(`
    SELECT a.*, u.username, u.display_name, u.avatar_url
    FROM activity a JOIN users u ON u.id = a.user_id
    WHERE a.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?) OR a.user_id = ?
    ORDER BY a.created_at DESC LIMIT 80
  `).all(req.user.id, req.user.id);
  res.json(list.map(x => ({ ...x, extra: x.extra ? JSON.parse(x.extra) : null })));
});

app.get('/api/feed/global', (req, res) => {
  const list = db.prepare(`
    SELECT a.*, u.username, u.display_name, u.avatar_url
    FROM activity a JOIN users u ON u.id = a.user_id
    ORDER BY a.created_at DESC LIMIT 50
  `).all();
  res.json(list.map(x => ({ ...x, extra: x.extra ? JSON.parse(x.extra) : null })));
});

// =====================================================
// SPA fallback
// =====================================================
app.get(['/', '/login', '/login.html', '/profile', '/movie/*', '/tv/*', '/search', '/popular', '/feed', '/lists', '/diary', '/u/*', '/list/*'], (req, res) => {
  res.sendFile(path.join(__dirname, 'site', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`🎬 Reelogue server: ${SITE_URL}  (port ${PORT})`);
});

module.exports = app;
