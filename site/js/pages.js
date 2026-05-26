// ============================================================
// PAGE RENDERS
// ============================================================
const app = () => document.getElementById('app');

// ====== LOGIN PAGE ======
async function pageLogin() {
  app().innerHTML = `
    <div class="login-page">
      <div class="login-card">
        <h1>Reelogue</h1>
        <p>Твой персональный кинодневник.<br>Следи за просмотрами, делись впечатлениями, открывай новое кино.</p>
        <button class="btn-telegram" id="tgLoginBtn">
          <span>📱</span><span>Войти через Telegram</span>
        </button>
        <p class="login-hint">Авторизация через Telegram-бота. Безопасно и без паролей.</p>
        <div id="loginStatus" style="margin-top:20px;"></div>
      </div>
    </div>
  `;
  document.getElementById('tgLoginBtn').onclick = async () => {
    const btn = document.getElementById('tgLoginBtn');
    btn.disabled = true;
    const status = document.getElementById('loginStatus');
    try {
      const { token, bot_url } = await API.authInit();
      window.open(bot_url, '_blank');
      status.innerHTML = `
        <div class="muted italic">Открой Telegram, следуй инструкциям бота...</div>
        <div class="spinner" style="margin-top:14px"></div>
        <div style="margin-top:14px"><a href="${bot_url}" target="_blank" class="btn btn-secondary btn-sm">Открыть бота ещё раз</a></div>
      `;
      // poll
      const poll = setInterval(async () => {
        try {
          const r = await API.authStatus(token);
          if (r.status === 'ready') {
            clearInterval(poll);
            status.innerHTML = '<div class="muted">Перенаправление...</div>';
            location.href = r.callback_url;
          } else if (r.status === 'expired') {
            clearInterval(poll);
            status.innerHTML = '<div style="color:var(--danger)">Срок ссылки истёк. Попробуй ещё раз.</div>';
            btn.disabled = false;
          }
        } catch (e) {}
      }, 2000);
    } catch (e) {
      toast('Ошибка: ' + e.message, true);
      btn.disabled = false;
    }
  };
}

// ====== HOME PAGE ======
async function pageHome() {
  app().innerHTML = `
    <div id="trendingSection"><div class="loading"><div class="spinner"></div></div></div>
    <div id="popularSection"></div>
    <div id="globalFeedSection"></div>
  `;
  try {
    const trending = await API.trending();
    const trendDiv = document.getElementById('trendingSection');
    trendDiv.innerHTML = '<div class="section-title">В тренде на этой неделе</div>';
    const grid = document.createElement('div');
    grid.className = 'media-grid';
    trending.results.slice(0, 12).forEach(item => grid.appendChild(mediaCard(item)));
    trendDiv.appendChild(grid);

    const pop = await API.popular(1);
    const popDiv = document.getElementById('popularSection');
    popDiv.innerHTML = '<div class="section-title">Популярные фильмы <a href="/popular" data-link style="font-size:.8rem;text-transform:none;letter-spacing:0">смотреть все →</a></div>';
    const g2 = document.createElement('div');
    g2.className = 'media-grid';
    pop.movies.slice(0, 12).forEach(item => { item.media_type = 'movie'; g2.appendChild(mediaCard(item)); });
    popDiv.appendChild(g2);

    const tvDiv = document.createElement('div');
    tvDiv.innerHTML = '<div class="section-title">Популярные сериалы</div>';
    const g3 = document.createElement('div');
    g3.className = 'media-grid';
    pop.tv.slice(0, 12).forEach(item => { item.media_type = 'tv'; g3.appendChild(mediaCard(item)); });
    tvDiv.appendChild(g3);
    popDiv.appendChild(tvDiv);

    // Global feed
    const feedDiv = document.getElementById('globalFeedSection');
    const gf = await API.globalFeed();
    if (gf.length > 0) {
      feedDiv.innerHTML = '<div class="section-title">Что обсуждают</div>';
      gf.slice(0, 8).forEach(a => {
        const item = el('div', { class: 'activity-item' });
        item.innerHTML = `
          <div class="avatar" style="background-image:url('${a.avatar_url || ''}')"></div>
          <div class="content">${activityText(a)}<br><span class="time">${timeAgo(a.created_at)}</span></div>
          ${a.poster_path ? `<div class="poster" style="background-image:url('${POSTER(a.poster_path, 'w154')}')" onclick="router.go('/${a.media_type}/${a.media_id}')"></div>` : '<div></div>'}
        `;
        feedDiv.appendChild(item);
      });
    }
  } catch (e) { toast('Ошибка загрузки: ' + e.message, true); }
}

// ====== POPULAR PAGE ======
async function pagePopular() {
  app().innerHTML = `<h1>Популярное</h1>
    <div class="list-tabs">
      <div class="list-tab active" data-tab="movies">Фильмы</div>
      <div class="list-tab" data-tab="tv">Сериалы</div>
    </div>
    <div id="popContent"><div class="loading"><div class="spinner"></div></div></div>`;
  const pop = await API.popular(1);
  const render = (kind) => {
    const arr = kind === 'movies' ? pop.movies : pop.tv;
    const c = document.getElementById('popContent');
    c.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'media-grid';
    arr.forEach(item => { item.media_type = kind === 'movies' ? 'movie' : 'tv'; grid.appendChild(mediaCard(item)); });
    c.appendChild(grid);
  };
  render('movies');
  document.querySelectorAll('.list-tab').forEach(t => {
    t.onclick = () => {
      document.querySelectorAll('.list-tab').forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      render(t.dataset.tab);
    };
  });
}

// ====== MOVIE / TV DETAIL ======
async function pageMedia(type, id) {
  app().innerHTML = '<div class="loading"><div class="spinner"></div></div>';
  try {
    const [media, info] = await Promise.all([API.media(type, id), API.mediaInfo(type, id)]);
    const title = getMediaTitle(media);
    const year = getMediaDate(media);
    const runtime = media.runtime ? `${media.runtime} мин` : (media.episode_run_time?.[0] ? `${media.episode_run_time[0]} мин/эпизод` : '');
    const me = window.currentUser;

    let html = `
      <div class="movie-hero" style="background-image:url('${BACKDROP(media.backdrop_path)}')">
        <div class="movie-hero-inner">
          <div class="movie-hero-poster"><img src="${POSTER(media.poster_path, 'w500')}" alt=""></div>
          <div class="movie-hero-info">
            <h1>${escapeHtml(title)} <span style="color:var(--text-dim);font-size:1.4rem">(${year})</span></h1>
            ${media.tagline ? `<div class="tagline">${escapeHtml(media.tagline)}</div>` : ''}
            <div class="meta-line">
              ${media.vote_average ? `<span>⭐ ${media.vote_average.toFixed(1)} TMDB</span>` : ''}
              ${runtime ? `<span>⏱ ${runtime}</span>` : ''}
              ${type === 'tv' && media.number_of_seasons ? `<span>📺 ${media.number_of_seasons} сезон(ов)</span>` : ''}
              ${media.original_language ? `<span>🌐 ${media.original_language.toUpperCase()}</span>` : ''}
            </div>
            <div class="genres">${(media.genres || []).map(g => `<span class="genre-tag">${escapeHtml(g.name)}</span>`).join('')}</div>
            <div class="overview">${escapeHtml(media.overview || 'Описание отсутствует.')}</div>
            <div class="movie-actions">
              <button class="btn" id="watchBtn">▶ Смотреть</button>
              ${me ? `
                <button class="btn btn-secondary" data-status="watching">Смотрю</button>
                <button class="btn btn-secondary" data-status="watched">Просмотрено</button>
                <button class="btn btn-secondary" data-status="want">Хочу посмотреть</button>
                <button class="btn btn-secondary" id="addToListBtn">+ В список</button>
                <button class="btn btn-secondary" id="setFavBtn">★ В любимые</button>
              ` : ''}
            </div>
          </div>
        </div>
      </div>

      <div class="movie-content">
        <div>
          ${media.trailer ? `
            <h2 style="color:var(--accent)">Трейлер</h2>
            <div class="trailer-container"><iframe src="https://www.youtube.com/embed/${media.trailer.key}" allowfullscreen></iframe></div>
          ` : ''}

          ${media.cast && media.cast.length ? `
            <h2 style="color:var(--accent);margin-top:24px">В ролях</h2>
            <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:24px">
              ${media.cast.slice(0,8).map(c => `
                <div style="text-align:center;width:100px">
                  <div style="width:100px;height:100px;border-radius:50%;background:var(--bg-3) center/cover;background-image:url('${POSTER(c.profile_path, 'w185')}')"></div>
                  <div style="font-size:.85rem;margin-top:6px">${escapeHtml(c.name)}</div>
                  <div style="font-size:.75rem;color:var(--text-dim);font-style:italic">${escapeHtml(c.character || '')}</div>
                </div>
              `).join('')}
            </div>` : ''}

          <h2 style="color:var(--accent);margin-top:24px">Рецензии</h2>
          ${me ? `
            <div class="review-form">
              <textarea id="reviewText" placeholder="Поделись впечатлениями..."></textarea>
              <button class="btn" id="submitReview">Опубликовать</button>
            </div>` : '<p class="muted italic">Войди, чтобы оставить рецензию.</p>'}
          <div id="reviewsList"></div>
        </div>

        <div>
          <div class="rating-widget">
            <h3>Твоя оценка</h3>
            ${me ? `
              <div class="rating-stars" id="ratingStars">
                ${[1,2,3,4,5,6,7,8,9,10].map(n => `<span class="star" data-rate="${n}">★</span>`).join('')}
              </div>
              <div class="rating-value" id="ratingValue">${info.user_rating ? info.user_rating + ' / 10' : 'Не оценено'}</div>
              ${info.user_rating ? '<button class="btn btn-sm btn-secondary" style="margin-top:10px" id="unrateBtn">Удалить оценку</button>' : ''}
            ` : '<div class="muted italic">Войди, чтобы оценивать.</div>'}
          </div>
          <div class="rating-widget">
            <h3>Рейтинг Reelogue</h3>
            <div class="rating-value">${info.avg_rating ? info.avg_rating.toFixed(1) + ' / 10' : '—'}</div>
            <div class="muted" style="font-size:.85rem">${info.rating_count} оценок</div>
          </div>
        </div>
      </div>
    `;
    app().innerHTML = html;

    // Кнопка "Смотреть"
    document.getElementById('watchBtn').onclick = () => {
      // kinopoisk -> sspoisk
      window.open(`https://www.sspoisk.ru/film/${media.id}/`, '_blank');
    };

    if (me) {
      // Set list
      document.querySelectorAll('[data-status]').forEach(b => {
        if (info.user_list_status === b.dataset.status) b.style.background = 'var(--accent)';
        b.onclick = async () => {
          try {
            await API.setList(type, +id, b.dataset.status, title, media.poster_path);
            toast('Сохранено');
            router.run();
          } catch (e) { toast(e.message, true); }
        };
      });

      // Add to custom list
      document.getElementById('addToListBtn').onclick = async () => {
        const lists = await API.myLists();
        let html = `<h2>Добавить в список</h2>`;
        if (lists.length === 0) {
          html += `<p class="muted">У тебя пока нет списков.</p>`;
        }
        html += `<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:16px">
          ${lists.map(l => `<button class="btn btn-secondary" data-list-id="${l.id}">${escapeHtml(l.name)} (${l.items_count})</button>`).join('')}
        </div>
        <h3>Создать новый список</h3>
        <div class="form-group"><input id="newListName" placeholder="Название списка"></div>
        <div class="form-group"><textarea id="newListDesc" placeholder="Описание (необязательно)"></textarea></div>
        <button class="btn" id="createListBtn">Создать и добавить</button>`;
        openModal(html);
        document.querySelectorAll('[data-list-id]').forEach(b => {
          b.onclick = async () => {
            await API.addToList(b.dataset.listId, { media_type: type, media_id: +id, title, poster_path: media.poster_path });
            toast('Добавлено в список');
            closeModal();
          };
        });
        document.getElementById('createListBtn').onclick = async () => {
          const name = document.getElementById('newListName').value.trim();
          if (!name) return;
          const r = await API.createList(name, document.getElementById('newListDesc').value);
          await API.addToList(r.id, { media_type: type, media_id: +id, title, poster_path: media.poster_path });
          toast('Список создан');
          closeModal();
        };
      };

      // Set as favorite (4 slots)
      document.getElementById('setFavBtn').onclick = async () => {
        let html = `<h2>В любимые фильмы</h2>
          <p class="muted">Выбери позицию (1–4):</p>
          <div style="display:flex;gap:10px;margin-top:14px">
            ${[1,2,3,4].map(n => `<button class="btn btn-secondary" data-pos="${n}">${n}</button>`).join('')}
          </div>`;
        openModal(html);
        document.querySelectorAll('[data-pos]').forEach(b => {
          b.onclick = async () => {
            await API.setFavorite(+b.dataset.pos, type, +id, title, media.poster_path);
            toast('Добавлено в любимые');
            closeModal();
          };
        });
      };

      // Rating stars
      const stars = document.getElementById('ratingStars');
      if (stars) {
        const setVisual = (val) => {
          stars.querySelectorAll('.star').forEach((s, i) => {
            s.classList.toggle('full', i < val);
          });
        };
        if (info.user_rating) setVisual(info.user_rating);
        stars.querySelectorAll('.star').forEach(s => {
          s.onmouseenter = () => setVisual(+s.dataset.rate);
          s.onclick = async () => {
            const r = +s.dataset.rate;
            try {
              await API.rate(type, +id, r, title, media.poster_path);
              toast('Оценка сохранена');
              router.run();
            } catch (e) { toast(e.message, true); }
          };
        });
        stars.onmouseleave = () => setVisual(info.user_rating || 0);
      }
      const unrateBtn = document.getElementById('unrateBtn');
      if (unrateBtn) unrateBtn.onclick = async () => {
        await API.unrate(type, +id);
        toast('Оценка удалена');
        router.run();
      };

      // Submit review
      document.getElementById('submitReview').onclick = async () => {
        const text = document.getElementById('reviewText').value.trim();
        if (text.length < 3) return toast('Слишком коротко', true);
        try {
          await API.review(type, +id, text, title, media.poster_path);
          toast('Рецензия опубликована');
          router.run();
        } catch (e) { toast(e.message, true); }
      };
    }

    // Render reviews
    const rl = document.getElementById('reviewsList');
    if (info.reviews.length === 0) {
      rl.innerHTML = '<p class="muted italic">Пока нет рецензий. Стань первым!</p>';
    } else {
      info.reviews.forEach(r => {
        const rev = el('div', { class: 'review' });
        rev.innerHTML = `
          <div class="review-header">
            <div class="avatar" style="background-image:url('${r.avatar_url || ''}')"></div>
            <div>
              <div class="author"><a href="/u/${r.username}" data-link>${escapeHtml(r.display_name)}</a></div>
              <div class="muted" style="font-size:.8rem;font-style:italic">@${escapeHtml(r.username)}</div>
            </div>
            <div class="time">${timeAgo(r.created_at)}</div>
          </div>
          ${r.user_rating ? `<div class="review-rating">${'★'.repeat(Math.round(r.user_rating))} ${r.user_rating}/10</div>` : ''}
          <div class="review-text">${escapeHtml(r.text)}</div>
          <div class="review-actions">
            <button data-act="toggle-comments">💬 Комментарии</button>
            ${me && me.id === r.user_id ? `<button data-act="delete">Удалить</button>` : ''}
          </div>
          <div class="comments-block hidden" data-rid="${r.id}"></div>
        `;
        rl.appendChild(rev);
        rev.querySelector('[data-act="toggle-comments"]').onclick = async () => {
          const block = rev.querySelector('.comments-block');
          block.classList.toggle('hidden');
          if (!block.classList.contains('hidden') && !block.dataset.loaded) {
            const list = await API.comments(r.id);
            block.innerHTML = list.map(c => `
              <div class="comment">
                <span class="author"><a href="/u/${c.username}" data-link>${escapeHtml(c.display_name)}</a></span>
                <span class="time">${timeAgo(c.created_at)}</span>
                <div>${escapeHtml(c.text)}</div>
              </div>`).join('') + (me ? `
                <div style="margin-top:8px;display:flex;gap:8px">
                  <input type="text" placeholder="Комментарий..." style="flex:1;background:var(--bg-3);border:1px solid var(--border);padding:6px;border-radius:4px;color:var(--text)" />
                  <button class="btn btn-sm">Отправить</button>
                </div>` : '');
            block.dataset.loaded = '1';
            if (me) {
              const input = block.querySelector('input');
              const btn = block.querySelector('button');
              btn.onclick = async () => {
                if (!input.value.trim()) return;
                await API.comment(r.id, input.value.trim());
                block.dataset.loaded = '';
                block.classList.add('hidden');
                rev.querySelector('[data-act="toggle-comments"]').click();
              };
            }
          }
        };
        const del = rev.querySelector('[data-act="delete"]');
        if (del) del.onclick = async () => {
          if (!confirm('Удалить рецензию?')) return;
          await API.deleteReview(r.id);
          router.run();
        };
      });
    }
  } catch (e) {
    app().innerHTML = `<h2>Ошибка загрузки</h2><p>${escapeHtml(e.message)}</p>`;
  }
}

// ====== PROFILE PAGE ======
async function pageProfile(username) {
  app().innerHTML = '<div class="loading"><div class="spinner"></div></div>';
  try {
    const [data, favs, diary, reviews, lists] = await Promise.all([
      API.user(username), API.getFavorites(username),
      API.userDiary(username), API.userReviews(username), API.userLists(username)
    ]);
    const u = data.user, s = data.stats;
    const isMe = data.is_me;

    let html = `
      <div class="profile-header">
        <div class="profile-avatar" style="background-image:url('${u.avatar_url || ''}')"></div>
        <div class="profile-info">
          <h1>${escapeHtml(u.display_name)}</h1>
          <div class="username">@${escapeHtml(u.username)}</div>
          <div class="bio" id="bioText">${escapeHtml(u.bio) || (isMe ? '<span class="muted italic">Добавь описание профиля</span>' : '')}</div>
        </div>
        <div>
          ${isMe ? `<button class="btn btn-secondary" id="editProfileBtn">Редактировать</button>
            <button class="btn btn-secondary" id="logoutBtn">Выйти</button>` : `
            <button class="btn ${data.is_following ? 'btn-secondary' : ''}" id="followBtn">${data.is_following ? 'Отписаться' : 'Подписаться'}</button>
          `}
        </div>
      </div>

      <div class="profile-stats">
        <div class="stat"><div class="stat-value">${s.watched}</div><div class="stat-label">Просмотрено</div></div>
        <div class="stat"><div class="stat-value">${s.watching}</div><div class="stat-label">Смотрит</div></div>
        <div class="stat"><div class="stat-value">${s.want}</div><div class="stat-label">Хочет</div></div>
        <div class="stat"><div class="stat-value">${s.reviews}</div><div class="stat-label">Рецензий</div></div>
        <div class="stat"><div class="stat-value">${s.ratings}</div><div class="stat-label">Оценок</div></div>
        <div class="stat"><div class="stat-value">${s.avg_rating ? s.avg_rating.toFixed(1) : '—'}</div><div class="stat-label">Средняя</div></div>
        <div class="stat" style="cursor:pointer" id="followersStat"><div class="stat-value">${s.followers}</div><div class="stat-label">Подписчиков</div></div>
        <div class="stat" style="cursor:pointer" id="followingStat"><div class="stat-value">${s.following}</div><div class="stat-label">Подписок</div></div>
      </div>

      <div class="section-title">★ Любимые фильмы</div>
      <div class="favorites-grid" id="favsGrid">
        ${[1,2,3,4].map(pos => {
          const f = favs.find(x => x.position === pos);
          if (f) return `<div class="favorite-slot has-movie" data-pos="${pos}" data-media-type="${f.media_type}" data-media-id="${f.media_id}">
            <img src="${POSTER(f.poster_path)}" alt="">
            ${isMe ? `<div class="remove" data-remove="${pos}">×</div>` : ''}
          </div>`;
          return `<div class="favorite-slot" data-pos="${pos}">${isMe ? `<div class="empty">+</div>` : ''}</div>`;
        }).join('')}
      </div>

      <div class="section-title">Кинодневник</div>
      <div id="diary"></div>

      ${reviews.length > 0 ? `<div class="section-title">Рецензии</div><div id="reviews"></div>` : ''}

      ${lists.length > 0 ? `<div class="section-title">Списки</div><div id="userListsBlock"></div>` : ''}
    `;

    app().innerHTML = html;

    // Diary
    const diaryDiv = document.getElementById('diary');
    if (diary.length === 0) diaryDiv.innerHTML = '<p class="muted italic">Пока пусто.</p>';
    diary.slice(0, 30).forEach(e => {
      const entry = document.createElement('div');
      entry.className = 'diary-entry';
      entry.innerHTML = `
        <div class="poster" style="background-image:url('${POSTER(e.poster_path, 'w154')}')" onclick="router.go('/${e.media_type}/${e.media_id}')"></div>
        <div>
          <a href="/${e.media_type}/${e.media_id}" data-link style="color:var(--text);font-size:1.1rem">${escapeHtml(e.title || '')}</a>
          <div class="muted" style="font-size:.85rem;font-style:italic">${timeAgo(e.created_at)} · ${e.action === 'rated' ? 'оценка' : e.action === 'reviewed' ? 'рецензия' : 'просмотрено'}</div>
        </div>
        <div class="rating">${e.rating ? '★ ' + e.rating + '/10' : ''}</div>
      `;
      diaryDiv.appendChild(entry);
    });

    // Reviews block
    const rev = document.getElementById('reviews');
    if (rev) {
      reviews.forEach(r => {
        const d = el('div', { class: 'review' });
        d.innerHTML = `
          <div class="review-header">
            <a href="/${r.media_type}/${r.media_id}" data-link><b>фильм/сериал</b></a>
            ${r.rating ? `<span class="review-rating" style="margin-left:auto">★ ${r.rating}/10</span>` : ''}
            <span class="time">${timeAgo(r.created_at)}</span>
          </div>
          <div class="review-text">${escapeHtml(r.text)}</div>
        `;
        rev.appendChild(d);
      });
    }

    // Custom lists
    const listsDiv = document.getElementById('userListsBlock');
    if (listsDiv) {
      lists.forEach(l => {
        const d = el('div', { class: 'review', style: 'cursor:pointer', onclick: () => router.go('/list/' + l.id) });
        d.innerHTML = `<h3 style="color:var(--accent)">${escapeHtml(l.name)} <small style="color:var(--text-dim);font-size:.8rem">(${l.items_count} элементов)</small></h3>
          <p class="muted">${escapeHtml(l.description || '')}</p>`;
        listsDiv.appendChild(d);
      });
    }

    // Edit profile (own profile)
    if (isMe) {
      document.getElementById('editProfileBtn').onclick = () => {
        openModal(`
          <h2>Редактировать профиль</h2>
          <div class="form-group"><label>Отображаемое имя</label><input id="ed_dn" value="${escapeHtml(u.display_name)}"></div>
          <div class="form-group"><label>О себе</label><textarea id="ed_bio" rows="4">${escapeHtml(u.bio || '')}</textarea></div>
          <button class="btn" id="saveProfile">Сохранить</button>
        `);
        document.getElementById('saveProfile').onclick = async () => {
          await API.updateProfile({
            display_name: document.getElementById('ed_dn').value,
            bio: document.getElementById('ed_bio').value
          });
          toast('Сохранено');
          closeModal();
          router.run();
        };
      };
      document.getElementById('logoutBtn').onclick = async () => {
        await API.logout();
        location.href = '/login';
      };

      // Favorite slots: add/remove
      document.querySelectorAll('.favorite-slot').forEach(slot => {
        const pos = +slot.dataset.pos;
        if (!slot.classList.contains('has-movie')) {
          slot.onclick = () => {
            openModal(`<h2>Добавить в любимые (позиция ${pos})</h2>
              <p class="muted">Найди фильм:</p>
              <input id="favSearch" class="search-page-input" placeholder="Поиск..." />
              <div id="favSearchResults"></div>`);
            const input = document.getElementById('favSearch');
            input.focus();
            input.oninput = debounce(async () => {
              if (input.value.length < 2) return;
              const r = await API.search(input.value);
              const c = document.getElementById('favSearchResults');
              c.innerHTML = '';
              r.results.filter(x => x.media_type !== 'person').slice(0, 8).forEach(item => {
                const row = el('div', { class: 'search-result-item' });
                row.innerHTML = `<img src="${POSTER(item.poster_path, 'w92')}"><div class="meta"><div class="title">${escapeHtml(getMediaTitle(item))}</div><div class="sub">${getMediaDate(item)}</div></div>`;
                row.onclick = async () => {
                  await API.setFavorite(pos, item.media_type, item.id, getMediaTitle(item), item.poster_path);
                  toast('Сохранено');
                  closeModal();
                  router.run();
                };
                c.appendChild(row);
              });
            }, 300);
          };
        } else {
          const rm = slot.querySelector('.remove');
          if (rm) rm.onclick = async (e) => {
            e.stopPropagation();
            await API.removeFavorite(pos);
            router.run();
          };
          slot.onclick = () => router.go(`/${slot.dataset.mediaType}/${slot.dataset.mediaId}`);
        }
      });
    } else {
      // Follow / unfollow
      document.getElementById('followBtn').onclick = async () => {
        if (data.is_following) await API.unfollow(username);
        else await API.follow(username);
        router.run();
      };
    }

    // Followers / following
    document.getElementById('followersStat').onclick = async () => showFollows(username, 'followers');
    document.getElementById('followingStat').onclick = async () => showFollows(username, 'following');

  } catch (e) {
    app().innerHTML = `<h2>Пользователь не найден</h2><p class="muted">${escapeHtml(e.message)}</p>`;
  }
}

async function showFollows(username, kind) {
  const f = await API.userFollows(username);
  const arr = f[kind];
  openModal(`<h2>${kind === 'followers' ? 'Подписчики' : 'Подписки'}</h2>
    ${arr.length === 0 ? '<p class="muted italic">Пусто.</p>' : arr.map(u => `
      <div class="activity-item" onclick="router.go('/u/${u.username}');closeModal()" style="cursor:pointer">
        <div class="avatar" style="background-image:url('${u.avatar_url || ''}')"></div>
        <div><b>${escapeHtml(u.display_name)}</b><br><span class="muted">@${escapeHtml(u.username)}</span></div>
        <div></div>
      </div>`).join('')}
  `);
}

// ====== SEARCH PAGE ======
async function pageSearch() {
  app().innerHTML = `<h1>Поиск</h1>
    <input id="bigSearch" class="search-page-input" placeholder="Введи название фильма или сериала..." />
    <div id="searchPageResults"><p class="muted italic">Начни вводить...</p></div>`;
  const input = document.getElementById('bigSearch');
  input.focus();
  input.oninput = debounce(async () => {
    const q = input.value.trim();
    const c = document.getElementById('searchPageResults');
    if (q.length < 2) { c.innerHTML = '<p class="muted italic">Минимум 2 символа</p>'; return; }
    const r = await API.search(q);
    const grid = document.createElement('div');
    grid.className = 'media-grid';
    r.results.filter(x => x.media_type !== 'person').forEach(item => grid.appendChild(mediaCard(item)));
    c.innerHTML = '';
    c.appendChild(grid);
  }, 300);
}

// ====== FEED PAGE ======
async function pageFeed() {
  app().innerHTML = '<h1>Лента активности</h1><div id="feedList"><div class="loading"><div class="spinner"></div></div></div>';
  try {
    const feed = await API.feed();
    const div = document.getElementById('feedList');
    if (feed.length === 0) {
      div.innerHTML = '<p class="muted italic">Здесь будет активность тебя и тех, на кого ты подписан. Найди интересных людей через рецензии!</p>';
      return;
    }
    div.innerHTML = '';
    feed.forEach(a => {
      const item = el('div', { class: 'activity-item' });
      item.innerHTML = `
        <div class="avatar" style="background-image:url('${a.avatar_url || ''}')"></div>
        <div class="content">${activityText(a)}<br><span class="time">${timeAgo(a.created_at)}</span></div>
        ${a.poster_path ? `<div class="poster" style="background-image:url('${POSTER(a.poster_path, 'w154')}')" onclick="router.go('/${a.media_type}/${a.media_id}')"></div>` : '<div></div>'}
      `;
      div.appendChild(item);
    });
  } catch (e) {
    location.href = '/login';
  }
}

// ====== LISTS PAGE ======
async function pageLists() {
  app().innerHTML = `<h1>Мои списки</h1>
    <div class="list-tabs">
      <div class="list-tab active" data-tab="watching">Смотрю</div>
      <div class="list-tab" data-tab="watched">Просмотрено</div>
      <div class="list-tab" data-tab="want">Хочу посмотреть</div>
      <div class="list-tab" data-tab="custom">Кастомные</div>
    </div>
    <div id="listsContent"><div class="loading"><div class="spinner"></div></div></div>`;
  const render = async (tab) => {
    const c = document.getElementById('listsContent');
    c.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    if (tab === 'custom') {
      const lists = await API.myLists();
      c.innerHTML = `<button class="btn" id="newListBtn" style="margin-bottom:16px">+ Новый список</button>`;
      if (lists.length === 0) c.innerHTML += '<p class="muted italic">Пока нет списков.</p>';
      lists.forEach(l => {
        const d = el('div', { class: 'review', style: 'cursor:pointer;display:flex;justify-content:space-between;align-items:center' });
        d.innerHTML = `<div onclick="router.go('/list/${l.id}')" style="flex:1">
          <h3 style="color:var(--accent)">${escapeHtml(l.name)}</h3>
          <p class="muted">${escapeHtml(l.description || '')} · ${l.items_count} элементов</p>
        </div>
        <button class="btn btn-sm btn-secondary" data-del="${l.id}">Удалить</button>`;
        c.appendChild(d);
      });
      document.getElementById('newListBtn').onclick = () => {
        openModal(`<h2>Новый список</h2>
          <div class="form-group"><input id="nl_name" placeholder="Название"></div>
          <div class="form-group"><textarea id="nl_desc" placeholder="Описание"></textarea></div>
          <button class="btn" id="nl_create">Создать</button>`);
        document.getElementById('nl_create').onclick = async () => {
          const n = document.getElementById('nl_name').value.trim();
          if (!n) return;
          await API.createList(n, document.getElementById('nl_desc').value);
          toast('Создано');
          closeModal();
          render('custom');
        };
      };
      document.querySelectorAll('[data-del]').forEach(b => b.onclick = async (e) => {
        e.stopPropagation();
        if (!confirm('Удалить список?')) return;
        await API.deleteList(b.dataset.del);
        render('custom');
      });
    } else {
      const list = await API.getList(tab);
      c.innerHTML = '';
      if (list.length === 0) { c.innerHTML = '<p class="muted italic">Пусто.</p>'; return; }
      const grid = document.createElement('div');
      grid.className = 'media-grid';
      list.forEach(item => {
        const card = mediaCard({ ...item, id: item.media_id, media_type: item.media_type });
        grid.appendChild(card);
      });
      c.appendChild(grid);
    }
  };
  render('watching');
  document.querySelectorAll('.list-tab').forEach(t => {
    t.onclick = () => {
      document.querySelectorAll('.list-tab').forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      render(t.dataset.tab);
    };
  });
}

// ====== CUSTOM LIST DETAIL ======
async function pageListDetail(id) {
  app().innerHTML = '<div class="loading"><div class="spinner"></div></div>';
  try {
    const { list, items } = await API.listItems(id);
    const me = window.currentUser;
    const isOwner = me && me.id === list.user_id;
    app().innerHTML = `<h1>${escapeHtml(list.name)}</h1>
      <p class="muted italic">Автор: <a href="/u/${list.username}" data-link>${escapeHtml(list.display_name)}</a></p>
      <p style="margin:14px 0 24px">${escapeHtml(list.description || '')}</p>
      <div class="media-grid" id="itemsGrid"></div>
    `;
    const grid = document.getElementById('itemsGrid');
    if (items.length === 0) grid.innerHTML = '<p class="muted italic">Список пуст.</p>';
    items.forEach(it => {
      const card = mediaCard({ ...it, id: it.media_id, media_type: it.media_type });
      if (isOwner) {
        const rm = el('button', { class: 'btn btn-sm btn-danger', style: 'margin-top:6px;width:100%' }, '× Удалить');
        rm.onclick = async (e) => {
          e.stopPropagation();
          await API.removeFromCustomList(id, it.id);
          router.run();
        };
        card.appendChild(rm);
      }
      grid.appendChild(card);
    });
  } catch (e) {
    app().innerHTML = `<h2>Список не найден</h2>`;
  }
}

// ====== DIARY PAGE (own) ======
async function pageDiary() {
  if (!window.currentUser) return router.go('/login');
  router.go('/u/' + window.currentUser.username);
}
