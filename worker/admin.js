// AUTO HUB — админ-API для менеджера (внутри Mini App).
// Доступ только если подписанный initData принадлежит MANAGER_CHAT_ID. Иначе 403.
// Записи идут через секретный ключ Supabase, который живёт только на сервере.

import { verifyInitData } from "./initdata.js";
import { setupBot } from "./tg.js";

const SUPABASE_URL = "https://ysuxvoltsmxyzynwpylo.supabase.co";
const PHOTO_BUCKET = "product-photos";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SKU_RE = /^[A-Za-z0-9-]{2,40}$/;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function sbHeaders(env, extra = {}) {
  return { apikey: env.SUPABASE_SECRET_KEY, authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`, ...extra };
}

async function sb(env, path, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: sbHeaders(env, { ...(init.body ? { "content-type": "application/json" } : {}), prefer: "return=representation", ...(init.headers || {}) }),
  });
  if (!res.ok) throw new Error(`supabase ${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// Проверка менеджера: подпись initData и совпадение с MANAGER_CHAT_ID
async function requireManager(env, initData) {
  if (!env.BOT_TOKEN || !env.SUPABASE_SECRET_KEY || !env.MANAGER_CHAT_ID) return { status: 500, error: "config" };
  if (!initData) return { status: 401, error: "no_init" };
  const session = await verifyInitData(initData, env.BOT_TOKEN);
  if (!session) return { status: 401, error: "bad_sign" };
  if (String(session.user?.id ?? "") !== String(env.MANAGER_CHAT_ID)) return { status: 403, error: "forbidden" };
  return { ok: true };
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

// Характеристики товара: { ключ: true | false | строка }. Пустые значения удаляются.
function normalizeSpecs(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (!/^[a-z_]{2,40}$/.test(key)) return null;
    if (val === null || val === "") continue;
    if (typeof val === "boolean") out[key] = val;
    else if (typeof val === "string" && val.trim().length <= 200) out[key] = val.trim();
    else return null;
  }
  return out;
}

function checkFields(fields) {
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (key === "title" && (typeof value !== "string" || value.trim().length < 3 || value.length > 200)) return "title";
    if (key === "sku" && (typeof value !== "string" || !SKU_RE.test(value))) return "sku";
    if (key === "price" && (typeof value !== "number" || !(value >= 0 && value < 1e6))) return "price";
    if (key === "is_visible" && typeof value !== "boolean") return "is_visible";
    if (key === "is_popular" && typeof value !== "boolean") return "is_popular";
    if (key === "category_id" && (typeof value !== "string" || !UUID_RE.test(value))) return "category_id";
    if (key === "lead_time_weeks" && value !== null && !(Number.isInteger(value) && value >= 1 && value <= 52)) return "lead_time_weeks";
    if (key === "description" && value !== null && (typeof value !== "string" || value.length > 2000)) return "description";
  }
  return null;
}

async function listProducts(env) {
  const products = await sb(
    env,
    "products?select=id,sku,title,description,price,currency,price_type,stock_status,is_visible,is_popular,category_id,specs,updated_at,lead_time_weeks,product_images(id,storage_path,is_main,sort_order),product_fitment(generation_id)&order=created_at.desc&limit=500",
    { method: "GET" }
  );
  return products.map((p) => ({
    ...p,
    product_images: [...(p.product_images || [])].sort((a, b) => (b.is_main - a.is_main) || (a.sort_order - b.sort_order)),
    fitment_ids: (p.product_fitment || []).map((f) => f.generation_id),
  }));
}

function escHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function tgSend(env, chatId, text) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML" }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Товар появился в наличии: пишем ждущим клиентам. Клиент, которому бот не может написать, остаётся в списке менеджера.
async function notifyWaitingClients(env, productId, title) {
  const waiting = await sb(env, `leads?select=id,telegram_user_id,contact&kind=eq.notify&status=eq.new&product_id=eq.${encodeURIComponent(productId)}`, { method: "GET" });
  if (!waiting?.length) return;
  const failed = [];
  let sent = 0;
  for (const lead of waiting) {
    const ok = lead.telegram_user_id
      ? await tgSend(env, lead.telegram_user_id, `<b>${escHtml(title)}</b> появился в наличии. Откройте каталог AUTO HUB, чтобы оформить заказ.`)
      : false;
    if (ok) {
      sent += 1;
      await sb(env, `leads?id=eq.${lead.id}`, { method: "PATCH", body: JSON.stringify({ status: "done" }), headers: { prefer: "return=minimal" } });
    } else {
      failed.push(lead.contact);
    }
  }
  const summary =
    `<b>${escHtml(title)}</b> в наличии. Ждали уведомления: ${waiting.length}, отправлено: ${sent}.` +
    (failed.length ? `\nНе удалось отправить, свяжитесь вручную: ${failed.map(escHtml).join(", ")}` : "");
  await tgSend(env, env.MANAGER_CHAT_ID, summary);
}

async function updateProduct(env, body) {
  if (!UUID_RE.test(body.id || "")) return { error: "id", status: 400 };
  const fields = {};
  for (const key of ["title", "price", "is_visible", "is_popular", "description", "stock_status", "lead_time_weeks"]) {
    if (body[key] !== undefined) fields[key] = body[key];
  }
  if (body.specs !== undefined) {
    const specs = normalizeSpecs(body.specs);
    if (!specs) return { error: "invalid_specs", status: 400 };
    fields.specs = specs;
  }
  if (Object.keys(fields).length === 0) return { error: "nothing", status: 400 };
  const bad = checkFields(fields);
  if (bad) return { error: `invalid_${bad}`, status: 400 };
  if (fields.price !== undefined) fields.price_type = "fixed";
  fields.updated_at = new Date().toISOString();
  // Нужен прежний статус, чтобы понять: товар только что появился в наличии
  let before = null;
  if (fields.stock_status === "in_stock") {
    try {
      [before] = await sb(env, `products?select=stock_status,title&id=eq.${encodeURIComponent(body.id)}`, { method: "GET" });
    } catch {
      before = null;
    }
  }
  await sb(env, `products?id=eq.${encodeURIComponent(body.id)}`, { method: "PATCH", body: JSON.stringify(fields), headers: { prefer: "return=minimal" } });
  if (before && before.stock_status !== "in_stock") {
    try {
      await notifyWaitingClients(env, body.id, fields.title ?? before.title);
    } catch {
      // Сбой уведомлений не должен ломать сохранение товара
    }
  }
  return { ok: true };
}

// Артикул генерируется автоматически: AH-<время base36>-<случайные 3 символа>
function generateSku() {
  return `AH-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
}

const STOCK_STATUSES = ["in_stock", "soon", "on_order", "out_of_stock"];

async function createProduct(env, body) {
  const row = {
    title: typeof body.title === "string" ? body.title.trim() : "",
    sku: typeof body.sku === "string" && body.sku.trim() ? body.sku.trim() : generateSku(),
    category_id: body.category_id,
    price: Number(body.price),
    currency: "BYN",
    price_type: "fixed",
    stock_status: STOCK_STATUSES.includes(body.stock_status) ? body.stock_status : "on_order",
    description: typeof body.description === "string" && body.description.trim() ? body.description.trim() : null,
    is_visible: body.is_visible !== false,
  };
  if (body.specs !== undefined) {
    const specs = normalizeSpecs(body.specs);
    if (!specs) return { error: "invalid_specs", status: 400 };
    row.specs = specs;
  }
  const bad = checkFields({ title: row.title, sku: row.sku, category_id: row.category_id, price: row.price, description: row.description, is_visible: row.is_visible });
  if (bad) return { error: `invalid_${bad}`, status: 400 };
  try {
    const [saved] = await sb(env, "products", { method: "POST", body: JSON.stringify(row) });
    return { ok: true, id: saved.id };
  } catch {
    return { error: "save_failed", status: 502 };
  }
}

// Дерево марок, моделей и поколений для выбора совместимости
async function catalogTree(env) {
  const [brands, models, generations, spec_definitions] = await Promise.all([
    sb(env, "brands?select=id,name&order=name.asc", { method: "GET" }),
    sb(env, "models?select=id,name,brand_id&order=name.asc", { method: "GET" }),
    sb(env, "generations?select=id,name,body,model_id&order=sort_order.asc", { method: "GET" }),
    sb(env, "spec_definitions?select=id,category_id,key,label,kind,true_label,false_label,sort_order,is_active&is_active=eq.true&order=sort_order.asc", { method: "GET" }),
  ]);
  return { brands, models, generations, spec_definitions };
}

async function createBrand(env, body) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 2 || name.length > 60) return { error: "invalid_name", status: 400 };
  const [saved] = await sb(env, "brands", { method: "POST", body: JSON.stringify({ name }) });
  return { ok: true, id: saved.id };
}

// Модель сразу получает одно поколение «Все поколения», чтобы её можно было выбрать
async function createModel(env, body) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!UUID_RE.test(body.brand_id || "")) return { error: "invalid_brand", status: 400 };
  if (name.length < 1 || name.length > 60) return { error: "invalid_name", status: 400 };
  const [model] = await sb(env, "models", { method: "POST", body: JSON.stringify({ name, brand_id: body.brand_id }) });
  await sb(env, "generations", { method: "POST", body: JSON.stringify({ name: "Все поколения", model_id: model.id }), headers: { prefer: "return=minimal" } });
  return { ok: true, id: model.id };
}

// Совместимость товара: полностью заменяем список поколений
async function setFitment(env, body) {
  if (!UUID_RE.test(body.product_id || "")) return { error: "id", status: 400 };
  const gens = Array.isArray(body.generation_ids) ? body.generation_ids : null;
  if (!gens || gens.length > 200 || !gens.every((g) => typeof g === "string" && UUID_RE.test(g))) return { error: "invalid_fitment", status: 400 };
  const pid = encodeURIComponent(body.product_id);
  await sb(env, `product_fitment?product_id=eq.${pid}`, { method: "DELETE", headers: { prefer: "return=minimal" } });
  if (gens.length) {
    const rows = [...new Set(gens)].map((generation_id) => ({ product_id: body.product_id, generation_id }));
    await sb(env, "product_fitment", { method: "POST", body: JSON.stringify(rows), headers: { prefer: "return=minimal" } });
  }
  await sb(env, `products?id=eq.${pid}`, { method: "PATCH", body: JSON.stringify({ updated_at: new Date().toISOString() }), headers: { prefer: "return=minimal" } });
  return { ok: true };
}

async function uploadPhoto(env, formData) {
  const productId = String(formData.get("product_id") || "");
  const file = formData.get("file");
  if (!UUID_RE.test(productId)) return { error: "product", status: 400 };
  if (!file || typeof file === "string") return { error: "file", status: 400 };
  if (!PHOTO_TYPES.includes(file.type)) return { error: "file_type", status: 400 };
  if (file.size > MAX_PHOTO_BYTES) return { error: "file_size", status: 400 };

  const [product] = await sb(env, `products?select=id,sku&id=eq.${encodeURIComponent(productId)}&limit=1`, { method: "GET" });
  if (!product) return { error: "not_found", status: 404 };

  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const storagePath = `${product.sku}/${Date.now()}.${ext}`;
  const up = await fetch(`${SUPABASE_URL}/storage/v1/object/${PHOTO_BUCKET}/${storagePath}`, {
    method: "POST",
    // Имя файла уникально (артикул + время), поэтому фото можно кэшировать надолго
    headers: sbHeaders(env, { "content-type": file.type, "cache-control": "max-age=31536000" }),
    body: await file.arrayBuffer(),
  });
  if (!up.ok) return { error: "save_failed", status: 502 };

  const existing = await sb(env, `product_images?select=id,is_main&product_id=eq.${encodeURIComponent(productId)}`, { method: "GET" });
  const isMain = !existing.some((r) => r.is_main);
  await sb(env, "product_images", {
    method: "POST",
    body: JSON.stringify({ product_id: productId, storage_path: storagePath, is_main: isMain, sort_order: existing.length }),
    headers: { prefer: "return=minimal" },
  });
  return { ok: true };
}

async function setMainPhoto(env, body) {
  if (!UUID_RE.test(body.product_id || "") || !UUID_RE.test(body.photo_id || "")) return { error: "id", status: 400 };
  const pid = encodeURIComponent(body.product_id);
  await sb(env, `product_images?product_id=eq.${pid}`, { method: "PATCH", body: JSON.stringify({ is_main: false }), headers: { prefer: "return=minimal" } });
  await sb(env, `product_images?id=eq.${encodeURIComponent(body.photo_id)}`, { method: "PATCH", body: JSON.stringify({ is_main: true }), headers: { prefer: "return=minimal" } });
  return { ok: true };
}

// Порядок дополнительных фото: главное всегда первое и меняется отдельно (photos/main)
async function reorderPhotos(env, body) {
  if (!UUID_RE.test(body.product_id || "")) return { error: "id", status: 400 };
  const ids = Array.isArray(body.photo_ids) ? body.photo_ids : null;
  if (!ids || ids.length > 50 || !ids.every((id) => typeof id === "string" && UUID_RE.test(id))) return { error: "invalid_photos", status: 400 };
  const pid = encodeURIComponent(body.product_id);
  const existing = await sb(env, `product_images?select=id&product_id=eq.${pid}`, { method: "GET" });
  const allowed = new Set(existing.map((x) => x.id));
  if (!ids.every((id) => allowed.has(id))) return { error: "not_found", status: 404 };
  for (let i = 0; i < ids.length; i++) {
    await sb(env, `product_images?id=eq.${encodeURIComponent(ids[i])}`, { method: "PATCH", body: JSON.stringify({ sort_order: i }), headers: { prefer: "return=minimal" } });
  }
  return { ok: true };
}

async function deletePhoto(env, body) {
  if (!UUID_RE.test(body.photo_id || "")) return { error: "id", status: 400 };
  const [photo] = await sb(env, `product_images?select=id,storage_path&id=eq.${encodeURIComponent(body.photo_id)}&limit=1`, { method: "GET" });
  if (!photo) return { error: "not_found", status: 404 };
  await sb(env, `product_images?id=eq.${encodeURIComponent(body.photo_id)}`, { method: "DELETE", headers: { prefer: "return=minimal" } });
  // Файл в хранилище удаляем, если это файл из бакета (не файл сайта)
  if (!photo.storage_path.startsWith("/") && !photo.storage_path.startsWith("http")) {
    await fetch(`${SUPABASE_URL}/storage/v1/object/${PHOTO_BUCKET}/${photo.storage_path}`, { method: "DELETE", headers: sbHeaders(env) });
  }
  return { ok: true };
}

// Удалить товар насовсем: только скрытый (чтобы не снести видимый по ошибке). Фото из хранилища тоже удаляем.
async function deleteProduct(env, body) {
  if (!UUID_RE.test(body.id || "")) return { error: "id", status: 400 };
  const [product] = await sb(env, `products?select=id,is_visible&id=eq.${encodeURIComponent(body.id)}&limit=1`, { method: "GET" });
  if (!product) return { error: "not_found", status: 404 };
  if (product.is_visible) return { error: "visible", status: 400 };
  const photos = await sb(env, `product_images?select=storage_path&product_id=eq.${encodeURIComponent(body.id)}`, { method: "GET" });
  await sb(env, `products?id=eq.${encodeURIComponent(body.id)}`, { method: "DELETE", headers: { prefer: "return=minimal" } });
  for (const ph of photos) {
    if (!ph.storage_path.startsWith("/") && !ph.storage_path.startsWith("http")) {
      await fetch(`${SUPABASE_URL}/storage/v1/object/${PHOTO_BUCKET}/${ph.storage_path}`, { method: "DELETE", headers: sbHeaders(env) });
    }
  }
  return { ok: true };
}

// Точка входа: /api/admin/<action>. Тело — JSON с полем initData (для загрузки фото — multipart).
// Курс валюты к белорусскому рублю: сколько BYN за 1 единицу. Только USD и RUB.
async function setRate(env, body) {
  if (!["USD", "RUB"].includes(body.currency)) return { error: "invalid_currency", status: 400 };
  const rate = Number(body.rate);
  if (!(rate > 0 && rate < 1000)) return { error: "invalid_rate", status: 400 };
  await sb(env, "currency_rates?on_conflict=currency", {
    method: "POST",
    headers: { "content-type": "application/json", prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ currency: body.currency, rate_to_byn: rate.toFixed(4), updated_at: new Date().toISOString() }),
  });
  return { ok: true };
}

export async function handleAdmin(request, env, action) {
  if (request.method !== "POST") return json({ error: "method" }, 405);

  let body;
  let formData = null;
  if (action === "photos/upload") {
    try {
      formData = await request.formData();
    } catch {
      return json({ error: "body" }, 400);
    }
    body = { initData: formData.get("initData") };
  } else {
    body = await readBody(request);
    if (!body) return json({ error: "body" }, 400);
  }

  const auth = await requireManager(env, body.initData);
  if (!auth.ok) return json({ error: auth.error }, auth.status);

  try {
    if (action === "me") return json({ ok: true });
    if (action === "catalog/tree") return json({ ok: true, ...(await catalogTree(env)) });
    if (action === "brands/create" || action === "models/create" || action === "fitment/set") {
      const r = action === "brands/create" ? await createBrand(env, body)
        : action === "models/create" ? await createModel(env, body)
        : await setFitment(env, body);
      return r.error ? json({ error: r.error }, r.status) : json(r);
    }
    if (action === "products/list") return json({ ok: true, products: await listProducts(env) });
    if (action === "bot/setup") {
      const r = await setupBot(env, new URL(request.url).origin);
      return r.error ? json({ error: r.error }, r.status) : json(r);
    }
    if (action === "rates/set") {
      const r = await setRate(env, body);
      return r.error ? json({ error: r.error }, r.status) : json(r);
    }
    if (action === "products/update") {
      const r = await updateProduct(env, body);
      return r.error ? json({ error: r.error }, r.status) : json(r);
    }
    if (action === "products/create") {
      const r = await createProduct(env, body);
      return r.error ? json({ error: r.error }, r.status) : json(r);
    }
    if (action === "photos/upload") {
      const r = await uploadPhoto(env, formData);
      return r.error ? json({ error: r.error }, r.status) : json(r);
    }
    if (action === "products/delete") {
      const r = await deleteProduct(env, body);
      return r.error ? json({ error: r.error }, r.status) : json(r);
    }
    if (action === "photos/main") {
      const r = await setMainPhoto(env, body);
      return r.error ? json({ error: r.error }, r.status) : json(r);
    }
    if (action === "photos/order") {
      const r = await reorderPhotos(env, body);
      return r.error ? json({ error: r.error }, r.status) : json(r);
    }
    if (action === "photos/delete") {
      const r = await deletePhoto(env, body);
      return r.error ? json({ error: r.error }, r.status) : json(r);
    }
    return json({ error: "not_found" }, 404);
  } catch {
    return json({ error: "save_failed" }, 502);
  }
}
