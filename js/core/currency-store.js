// Выбранная валюта каталога (localStorage). Ошибки доступа к хранилищу не ломают экран.

const KEY = "autohub:currency";

export function getCurrency() {
  try {
    return localStorage.getItem(KEY) || "BYN";
  } catch {
    return "BYN";
  }
}

export function setCurrency(code) {
  try {
    localStorage.setItem(KEY, code);
  } catch {
    /* см. выше */
  }
}
