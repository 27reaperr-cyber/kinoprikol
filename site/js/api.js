// API layer
const API = {
  async req(url, opts = {}) {
    const r = await fetch(url, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    if (!r.ok) {
      const err = await r.json().catch(() => ({ error: 'request failed' }));
      throw new Error(err.error || 'request failed');
    }
    return r.json();
  },
  get(u) { return this.req(u); },
  post(u, body) { return this.req(u, { method: 'POST', body }); },
  del(u) { return this.req(u, { method: 'DELETE' }); },

  // Auth
  authInit() { return this.post('/api/auth/init'); },
  authStatus(token) { return this.get('/api/auth/status?token=' + token); },
  logout() { return this.post('/api/auth/logout'); },
  me() { return this.get('/api/me'); },

  // TMDB
  popular(page) { return this.get('/api/tmdb/popular?page=' + (page || 1)); },
  trending() { return this.get('/api/tmdb/trending'); },
  search(q) { return this.get('/api/tmdb/search?q=' + encodeURIComponent(q)); },
  random() { return this.get('/api/tmdb/random'); },
  media(type, id) { return this.get(`/api/tmdb/${type}/${id}`); },
  mediaInfo(type, id) { return this.get(`/api/media/${type}/${id}/info`); },

  // Ratings / Reviews
  rate(type, id, rating, title, poster_path) {
    return this.post(`/api/media/${type}/${id}/rate`, { rating, title, poster_path });
  },
  unrate(type, id) { return this.del(`/api/media/${type}/${id}/rate`); },
  review(type, id, text, title, poster_path) {
    return this.post(`/api/media/${type}/${id}/review`, { text, title, poster_path });
  },
  deleteReview(id) { return this.del(`/api/review/${id}`); },
  comments(id) { return this.get(`/api/review/${id}/comments`); },
  comment(id, text) { return this.post(`/api/review/${id}/comment`, { text }); },

  // Lists
  setList(media_type, media_id, status, title, poster_path) {
    return this.post('/api/list/set', { media_type, media_id, status, title, poster_path });
  },
  removeFromList(type, id) { return this.del(`/api/list/${type}/${id}`); },
  getList(status) { return this.get(`/api/list/${status}`); },

  // Favorites
  getFavorites(username) { return this.get('/api/favorites/' + username); },
  setFavorite(position, media_type, media_id, title, poster_path) {
    return this.post('/api/favorites', { position, media_type, media_id, title, poster_path });
  },
  removeFavorite(pos) { return this.del('/api/favorites/' + pos); },

  // Custom lists
  myLists() { return this.get('/api/lists'); },
  userLists(username) { return this.get('/api/lists/user/' + username); },
  createList(name, description) { return this.post('/api/lists', { name, description }); },
  deleteList(id) { return this.del('/api/lists/' + id); },
  listItems(id) { return this.get(`/api/lists/${id}/items`); },
  addToList(id, item) { return this.post(`/api/lists/${id}/items`, item); },
  removeFromCustomList(id, itemId) { return this.del(`/api/lists/${id}/items/${itemId}`); },

  // Users
  user(username) { return this.get('/api/user/' + username); },
  updateProfile(data) { return this.post('/api/profile', data); },
  userDiary(username) { return this.get(`/api/user/${username}/diary`); },
  userReviews(username) { return this.get(`/api/user/${username}/reviews`); },
  follow(username) { return this.post('/api/follow/' + username); },
  unfollow(username) { return this.del('/api/follow/' + username); },
  userFollows(username) { return this.get(`/api/user/${username}/follows`); },

  // Feed
  feed() { return this.get('/api/feed'); },
  globalFeed() { return this.get('/api/feed/global'); }
};
