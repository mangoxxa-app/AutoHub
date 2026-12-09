// Избранное на устройстве (localStorage). Ошибки доступа к хранилищу не ломают экран.

const KEY = "autohub:favorites";

function read() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* хранилище недоступно: избранное только на время сессии */
  }
}

export function getFavorites() {
  return read();
}

export function isFavorite(id) {
  return read().includes(id);
}

export function toggleFavorite(id) {
  const list = read();
  const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  write(next);
  return next.includes(id);
}

// Полная замена списка (после ответа сервера)
export function setFavorites(ids) {
  try {
    localStorage.setItem(KEY, JSON.stringify(Array.isArray(ids) ? ids : []));
  } catch {
    /* хранилище недоступно: список только на сессию */
  }
}
