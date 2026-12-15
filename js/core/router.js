// Маршрутизация по хешу (#home, #catalog, ...) и переключение темы экрана.
// Каждый маршрут — функция, которая загружает модуль из js/screens (поля: theme, render, mount).
// Модуль грузится только при переходе на экран, поэтому первый показ не ждёт остальные экраны.

import { syncTelegramColors, setBackButton } from "./telegram.js";

const DEFAULT_ROUTE = "home";

export function createRouter({ outlet, body, routes, onNavigate }) {
  // Счётчик переходов: если пользователь ушёл дальше, пока экран грузился, старый ответ не показываем
  let token = 0;

  async function show() {
    const current = ++token;
    setBackButton(null); // экран сам включит кнопку назад, если нужно
    // Ссылка может нести параметр: #catalog/<id> — откроет карточку товара
    const [base, param] = (location.hash || `#${DEFAULT_ROUTE}`).slice(1).split("/");
    const activeName = routes[base] ? base : DEFAULT_ROUTE;

    outlet.innerHTML = '<p class="muted">Загрузка…</p>';
    let screen;
    try {
      screen = (await routes[activeName]()).default;
    } catch (error) {
      console.error(error);
      if (current === token) outlet.innerHTML = '<p class="muted">Не удалось загрузить экран. Попробуйте обновить.</p>';
      return;
    }
    if (current !== token) return;
    if (param && activeName === base) screen.openFromLink?.(decodeURIComponent(param));

    body.classList.toggle("theme-dark", screen.theme === "dark");
    body.classList.toggle("theme-light", screen.theme === "light");
    syncTelegramColors(screen.theme);

    document.querySelectorAll("[data-tab]").forEach((link) => {
      const isActive = link.dataset.tab === activeName;
      link.classList.toggle("active", isActive);
      if (isActive) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });

    try {
      const html = await screen.render();
      if (current !== token) return;
      outlet.innerHTML = html;
      // Необязательный шаг: экран подключает свои обработчики после отрисовки
      await screen.mount?.(outlet);
    } catch (error) {
      console.error(error);
      if (current === token) outlet.innerHTML = '<p class="muted">Не удалось загрузить экран. Попробуйте обновить.</p>';
    }
    if (current !== token) return;
    window.scrollTo(0, 0);
    onNavigate?.(activeName);
  }

  function start() {
    window.addEventListener("hashchange", show);
    show();
  }

  return { start, show };
}
