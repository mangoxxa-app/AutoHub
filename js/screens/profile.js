import { getTelegramUser } from "../core/telegram.js";
import { escapeHtml } from "../core/dom.js";

export default {
  theme: "dark",
  async render() {
    const user = getTelegramUser();
    const name = user
      ? [user.first_name, user.last_name].filter(Boolean).join(" ")
      : "Гость";
    const hint = user ? "Вход через Telegram" : "Откройте приложение из Telegram";
    return `
      <h1>Профиль</h1>
      <div class="tile profile-card">
        <strong>${escapeHtml(name)}</strong>
        <small class="muted">${escapeHtml(hint)}</small>
      </div>
    `;
  },
};
