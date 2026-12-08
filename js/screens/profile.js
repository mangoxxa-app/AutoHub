import { getTelegramUser } from "../core/telegram.js";
import { escapeHtml } from "../core/dom.js";
import { isManager } from "../data/admin-api.js";

export default {
  theme: "dark",
  async render() {
    const user = getTelegramUser();
    const name = user
      ? [user.first_name, user.last_name].filter(Boolean).join(" ")
      : "Гость";
    const hint = user ? "Вход через Telegram" : "Откройте приложение из Telegram";
    // Раздел управления виден только менеджеру (проверку делает сервер)
    const manager = user ? await isManager() : false;
    return `
      <h1>Профиль</h1>
      <div class="tile profile-card">
        <strong>${escapeHtml(name)}</strong>
        <small class="muted">${escapeHtml(hint)}</small>
      </div>
      ${manager ? `<a class="btn" href="#admin">Управление каталогом</a>` : ""}
    `;
  },
};
