// Личные данные через сервер (избранное и заявки). Нужен вход через Telegram (initData).
// Без initData или при ошибке сети возвращаем null: экран работает по локальным данным.

import { getWebApp } from "../core/telegram.js";

async function call(path, body = {}) {
  const initData = getWebApp()?.initData || "";
  if (!initData) return null;
  try {
    const res = await fetch(`/api/me/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, initData }),
    });
    const data = await res.json().catch(() => null);
    return res.ok && data?.ok ? data : null;
  } catch {
    return null;
  }
}

export async function fetchFavoriteIds() {
  const data = await call("favorites/list");
  return data ? data.ids : null;
}

export function setFavoriteRemote(productId, on) {
  return call("favorites/set", { product_id: productId, on });
}

export async function fetchMyLeads() {
  const data = await call("leads");
  return data ? data.items : null;
}
