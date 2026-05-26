// Utilities
const TMDB_IMG = 'https://image.tmdb.org/t/p/';
const POSTER = (p, size = 'w342') => p ? `${TMDB_IMG}${size}${p}` : '/assets/no-poster.svg';
const BACKDROP = (p, size = 'original') => p ? `${TMDB_IMG}${size}${p}` : '';

function el(tag, attrs = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') for (const [dk, dv] of Object.entries(v)) e.dataset[dk] = dv;
    else e.setAttribute(k, v);
  }
  if (Array.isArray(children)) children.forEach(c => c && e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
  else if (children) e.textContent = children;
  return e;
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'только что';
  if (s < 3600) return `${Math.floor(s/60)} мин назад`;
  if (s < 86400) return `${Math.floor(s/3600)} ч назад`;
  if (s < 86400 * 7) return `${Math.floor(s/86400)} дн назад`;
  const d = new Date(ts);
  return d.toLocaleDateString('ru-RU');
}

function toast(msg, isError = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.toggle('error', isError);
  t.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => t.classList.remove('show'), 2500);
}

function openModal(html) {
  const m = document.getElementById('modal');
  const c = document.getElementById('modalContent');
  c.innerHTML = `<button class="modal-close" onclick="closeModal()">×</button>` + html;
  m.classList.add('open');
}
function closeModal() {
  document.getElementById('modal').classList.remove('open');
}
document.getElementById('modal').addEventListener('click', (e) => {
  if (e.target.id === 'modal') closeModal();
});

function getMediaTitle(item) {
  return item.title || item.name || 'Без названия';
}
function getMediaDate(item) {
  const d = item.release_date || item.first_air_date;
  return d ? d.slice(0, 4) : '';
}
function getMediaType(item) {
  return item.media_type || (item.title ? 'movie' : 'tv');
}

// Карточка фильма
function mediaCard(item) {
  const type = getMediaType(item);
  const card = el('div', { class: 'media-card', onclick: () => router.go(`/${type}/${item.id}`) });
  const poster = el('div', { class: 'media-poster' });
  poster.appendChild(el('img', { src: POSTER(item.poster_path), alt: getMediaTitle(item), loading: 'lazy' }));
  if (item.vote_average) {
    poster.appendChild(el('div', { class: 'media-rating' }, item.vote_average.toFixed(1)));
  }
  card.appendChild(poster);
  card.appendChild(el('div', { class: 'title' }, getMediaTitle(item)));
  card.appendChild(el('div', { class: 'sub' }, getMediaDate(item) + (type === 'tv' ? ' · Сериал' : '')));
  return card;
}

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

function activityText(a) {
  const u = `<a href="/u/${a.username}" data-link>${escapeHtml(a.display_name)}</a>`;
  const m = a.media_id ? `<a href="/${a.media_type}/${a.media_id}" data-link>${escapeHtml(a.title || 'фильм')}</a>` : '';
  switch (a.action) {
    case 'rated': return `${u} оценил(а) ${m} на <b style="color:var(--accent)">${a.extra?.rating || ''}</b>/10`;
    case 'reviewed': return `${u} написал(а) рецензию на ${m}`;
    case 'list_watched': return `${u} отметил(а) ${m} как просмотренное`;
    case 'list_watching': return `${u} начал(а) смотреть ${m}`;
    case 'list_want': return `${u} хочет посмотреть ${m}`;
    default: return `${u} что-то сделал(а)`;
  }
}
