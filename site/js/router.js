// Simple SPA router
const router = {
  routes: [],
  add(pattern, handler) { this.routes.push({ pattern, handler }); return this; },
  go(path) {
    if (path === location.pathname + location.search) return this.run();
    history.pushState({}, '', path);
    this.run();
  },
  run() {
    const path = location.pathname;
    for (const { pattern, handler } of this.routes) {
      const m = path.match(pattern);
      if (m) {
        // Очистим активные ссылки
        document.querySelectorAll('.nav a').forEach(a => a.classList.remove('active'));
        const active = document.querySelector(`.nav a[href="${path}"]`);
        if (active) active.classList.add('active');
        document.getElementById('app').scrollTo?.(0, 0);
        window.scrollTo(0, 0);
        // закроем меню поиска
        document.getElementById('searchResults').classList.remove('open');
        handler(...m.slice(1));
        return;
      }
    }
    document.getElementById('app').innerHTML = '<h2>Страница не найдена</h2>';
  }
};

window.addEventListener('popstate', () => router.run());

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (a) {
    e.preventDefault();
    router.go(a.getAttribute('href'));
  }
});
