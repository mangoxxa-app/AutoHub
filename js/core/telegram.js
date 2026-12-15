// Обёртка над Telegram Mini App SDK.
// Все обращения к window.Telegram находятся только здесь.
// Серверная проверка initData выполняется в functions/ (этап 3), здесь только клиентская часть.

export function getWebApp() {
  return window.Telegram?.WebApp ?? null;
}

export function initTelegram() {
  const tg = getWebApp();
  if (!tg) return;
  tg.ready();
  tg.expand();
}

// Возвращает данные пользователя, если приложение открыто из Telegram.
export function getTelegramUser() {
  return getWebApp()?.initDataUnsafe?.user ?? null;
}

// Системная кнопка «назад» Telegram (вверху приложения). handler = null — скрыть.
let backHandler = null;
export function setBackButton(handler) {
  const bb = getWebApp()?.BackButton;
  if (!bb) return;
  if (backHandler) bb.offClick?.(backHandler);
  backHandler = handler;
  if (handler) {
    bb.onClick(handler);
    bb.show();
  } else {
    bb.hide();
  }
}

// Цвет шапки и фона Telegram под тему экрана.
export function syncTelegramColors(theme) {
  const tg = getWebApp();
  if (!tg) return;
  const color = theme === "dark" ? "#0b0b0f" : "#f5f5f7";
  tg.setHeaderColor?.(color);
  tg.setBackgroundColor?.(color);
}
