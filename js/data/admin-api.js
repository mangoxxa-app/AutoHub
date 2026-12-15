// Админ-API: все записи идут через сервер (Worker), проверяющий подпись Telegram и менеджера.
// Здесь только запросы; данные не хранятся.

import { getWebApp } from "../core/telegram.js";

const BASE = "/api/admin";

function initData() {
  return getWebApp()?.initData || "";
}

async function call(action, body = {}) {
  const res = await fetch(`${BASE}/${action}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, initData: initData() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new AdminError(data.error || "network", res.status);
  return data;
}

export class AdminError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

// Проверка доступа: true только для менеджера
export async function isManager() {
  try {
    await call("me");
    return true;
  } catch {
    return false;
  }
}

export async function listAdminProducts() {
  return (await call("products/list")).products;
}

export function setupBot() {
  return call("bot/setup");
}

export function setRate(currency, rate) {
  return call("rates/set", { currency, rate });
}

export function updateProduct(id, fields) {
  return call("products/update", { id, ...fields });
}

export function createProduct(fields) {
  return call("products/create", fields);
}

export async function uploadPhoto(productId, file) {
  const form = new FormData();
  form.append("initData", initData());
  form.append("product_id", productId);
  form.append("file", file);
  const res = await fetch(`${BASE}/photos/upload`, { method: "POST", body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new AdminError(data.error || "network", res.status);
  return data;
}

export function reorderPhotos(productId, photoIds) {
  return call("photos/order", { product_id: productId, photo_ids: photoIds });
}

export function setMainPhoto(productId, photoId) {
  return call("photos/main", { product_id: productId, photo_id: photoId });
}

export function deleteProduct(productId) {
  return call("products/delete", { id: productId });
}

export function deletePhoto(photoId) {
  return call("photos/delete", { photo_id: photoId });
}

export function getCatalogTree() {
  return call("catalog/tree");
}

export function createBrand(name) {
  return call("brands/create", { name });
}

export function createModel(brandId, name) {
  return call("models/create", { brand_id: brandId, name });
}

export function setFitment(productId, generationIds) {
  return call("fitment/set", { product_id: productId, generation_ids: generationIds });
}
