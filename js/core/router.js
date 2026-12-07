// Маршрутизация по хешу (#home, #catalog, ...) и переключение темы экрана.
// Каждый маршрут — модуль из js/screens с полями: theme ("dark" | "light") и render().

import { syncTelegramColors } from "./telegram.js";

const DEFAULT_ROUTE = "home";

export function createRouter({ outlet, body, routes, onNavigate }) {
  async function show() {
    const name = (location.hash || `#${DEFAULT_ROUTE}`).slice(1);
    const screen = routes[name] ?? routes[DEFAULT_ROUTE];
    const activeName = routes[name] ? name : DEFAULT_ROUTE;

    body.classList.toggle("theme-dark", screen.theme === "dark");
    body.classList.toggle("theme-light", screen.theme === "light");
    syncTelegramColors(screen.theme);

    document.querySelectorAll("[data-tab]").forEach((link) => {
      const isActive = link.dataset.tab === activeName;
      link.classList.toggle("active", isActive);
      if (isActive) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });

    outlet.innerHTML = '<p class="muted">Загрузка…</p>';
    try {
      outlet.innerHTML = await screen.render();
      // Необязательный шаг: экран подключает свои обработчики после отрисовки
      await screen.mount?.(outlet);
    } catch (error) {
      console.error(error);
      outlet.innerHTML = '<p class="muted">Не удалось загрузить экран. Попробуйте обновить.</p>';
    }
    window.scrollTo(0, 0);
    onNavigate?.(activeName);
  }

  function start() {
    window.addEventListener("hashchange", show);
    show();
  }

  return { start, show };
}
