// Точка входа клиента. Только сборка модулей и запуск; бизнес-логики здесь нет.

import { initTelegram } from "./core/telegram.js";
import { createRouter } from "./core/router.js";
import { prefetchCatalog } from "./data/repository.js";
// Экраны грузятся по требованию (см. router.js). admin — не в нижнем меню: открывается по ссылке из профиля менеджера.
const routes = {
  home: () => import("./screens/home.js"),
  catalog: () => import("./screens/catalog.js"),
  favorites: () => import("./screens/favorites.js"),
  profile: () => import("./screens/profile.js"),
  admin: () => import("./screens/admin.js"),
  guide: () => import("./screens/guide.js"),
};

initTelegram();

const router = createRouter({
  outlet: document.getElementById("view"),
  body: document.body,
  routes,
});

router.start();

// Прогрев каталога после первого показа, чтобы переход в каталог не ждал сеть
setTimeout(() => prefetchCatalog(), 800);
