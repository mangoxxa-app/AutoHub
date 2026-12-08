// Точка входа клиента. Только сборка модулей и запуск; бизнес-логики здесь нет.

import { initTelegram } from "./core/telegram.js";
import { createRouter } from "./core/router.js";
import home from "./screens/home.js";
import catalog from "./screens/catalog.js";
import favorites from "./screens/favorites.js";
import profile from "./screens/profile.js";
import admin from "./screens/admin.js";
import guide from "./screens/guide.js";

// admin — не в нижнем меню: открывается по ссылке из профиля менеджера
const routes = { home, catalog, favorites, profile, admin, guide };

initTelegram();

const router = createRouter({
  outlet: document.getElementById("view"),
  body: document.body,
  routes,
});

router.start();
