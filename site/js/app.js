// ============================================================
// APP BOOTSTRAP
// ============================================================
window.currentUser = null;

async function bootstrap() {
  // Загружаем данные пользователя
  try {
    const r = await API.me();
    if (r.authenticated) window.currentUser = r.user;
  } catch (e) {}

  renderUserMenu();
  setupGlobalSearch();
  setupRandomButton();
  setupRoutes();
  router.run();
}

function renderUserMenu() {
  const menu = document.getElementById('userMenu');
  if (window.currentUser) {
    const u = window.currentUser;
    menu.innerHTML = `
      <a href="/u/${u.username}" data-link style="display:flex;align-items:center;gap:8px;color:var(--text)">
        <div class="avatar" style="background-image:url('${u.avatar_url || ''}')"></div>
        <span class="username">${escapeHtml(u.display_name)}</span>
      </a>
    `;
    document.querySelectorAll('.auth-only').forEach(e => e.style.display = '');
  } else {
    menu.innerHTML = `<a href="/login" class="btn-login" data-link>Войти</a>`;
    document.querySelectorAll('.auth-only').forEach(e => e.style.display = 'none');
  }
}

function setupGlobalSearch() {
  const input = document.getElementById('globalSearch');
  const results = document.getElementById('searchResults');
  const update = debounce(async () => {
    const q = input.value.trim();
    if (q.length < 2) { results.classList.remove('open'); return; }
    try {
      const r = await API.search(q);
      const items = r.results.filter(x => x.media_type !== 'person').slice(0, 8);
      results.innerHTML = '';
      if (items.length === 0) {
        results.innerHTML = '<div class="search-result-item muted italic">Ничего не найдено</div>';
      } else {
        items.forEach(item => {
          const row = el('div', { class: 'search-result-item' });
          row.innerHTML = `<img src="${POSTER(item.poster_path, 'w92')}" alt="">
            <div class="meta">
              <div class="title">${escapeHtml(getMediaTitle(item))}</div>
              <div class="sub">${getMediaDate(item)} · ${item.media_type === 'movie' ? 'Фильм' : 'Сериал'}</div>
            </div>`;
          row.onclick = () => {
            input.value = '';
            results.classList.remove('open');
            router.go(`/${item.media_type}/${item.id}`);
          };
          results.appendChild(row);
        });
      }
      results.classList.add('open');
    } catch (e) {}
  }, 300);

  input.addEventListener('input', update);
  input.addEventListener('focus', () => { if (input.value.trim().length >= 2) results.classList.add('open'); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim()) {
      results.classList.remove('open');
      router.go('/search?q=' + encodeURIComponent(input.value.trim()));
    }
    if (e.key === 'Escape') results.classList.remove('open');
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-box')) results.classList.remove('open');
  });
}

function setupRandomButton() {
  document.getElementById('randomBtn').onclick = async () => {
    try {
      const r = await API.random();
      router.go(`/${r.media_type}/${r.id}`);
    } catch (e) { toast('Ошибка', true); }
  };
}

function setupRoutes() {
  router
    .add(/^\/$/, pageHome)
    .add(/^\/login$/, pageLogin)
    .add(/^\/login\.html$/, pageLogin)
    .add(/^\/popular$/, pagePopular)
    .add(/^\/search/, pageSearch)
    .add(/^\/feed$/, pageFeed)
    .add(/^\/lists$/, () => { if (!window.currentUser) return router.go('/login'); pageLists(); })
    .add(/^\/diary$/, pageDiary)
    .add(/^\/list\/(\d+)$/, pageListDetail)
    .add(/^\/u\/([^\/]+)$/, pageProfile)
    .add(/^\/profile$/, () => { if (!window.currentUser) return router.go('/login'); router.go('/u/' + window.currentUser.username); })
    .add(/^\/(movie|tv)\/(\d+)/, pageMedia);
}

bootstrap();
