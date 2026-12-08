// AUTO HUB — админ-API для менеджера (внутри Mini App).
// Доступ только если подписанный initData принадлежит MANAGER_CHAT_ID. Иначе 403.
// Записи идут через секретный ключ Supabase, который живёт только на сервере.

import { verifyInitData } from "./initdata.js";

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

function checkFields(fields) {
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (key === "title" && (typeof value !== "string" || value.trim().length < 3 || value.length > 200)) return "title";
    if (key === "sku" && (typeof value !== "string" || !SKU_RE.test(value))) return "sku";
    if (key === "price" && (typeof value !== "number" || !(value >= 0 && value < 1e6))) return "price";
    if (key === "is_visible" && typeof value !== "boolean") return "is_visible";
    if (key === "category_id" && (typeof value !== "string" || !UUID_RE.test(value))) return "category_id";
    if (key === "description" && value !== null && (typeof value !== "string" || value.length > 2000)) return "description";
  }
  return null;
}

async function listProducts(env) {
  const products = await sb(
    env,
    "products?select=id,sku,title,description,price,currency,price_type,stock_status,is_visible,category_id,product_images(id,storage_path,is_main,sort_order)&order=created_at.desc&limit=500",
    { method: "GET" }
  );
  return products.map((p) => ({
    ...p,
    product_images: [...(p.product_images || [])].sort((a, b) => (b.is_main - a.is_main) || (a.sort_order - b.sort_order)),
  }));
}

async function updateProduct(env, body) {
  if (!UUID_RE.test(body.id || "")) return { error: "id", status: 400 };
  const fields = {};
  for (const key of ["title", "price", "is_visible", "description", "stock_status"]) {
    if (body[key] !== undefined) fields[key] = body[key];
  }
  if (Object.keys(fields).length === 0) return { error: "nothing", status: 400 };
  const bad = checkFields(fields);
  if (bad) return { error: `invalid_${bad}`, status: 400 };
  if (fields.price !== undefined) fields.price_type = "fixed";
  await sb(env, `products?id=eq.${encodeURIComponent(body.id)}`, { method: "PATCH", body: JSON.stringify(fields), headers: { prefer: "return=minimal" } });
  return { ok: true };
}

async function createProduct(env, body) {
  const row = {
    title: typeof body.title === "string" ? body.title.trim() : "",
    sku: typeof body.sku === "string" ? body.sku.trim() : "",
    category_id: body.category_id,
    price: Number(body.price),
    currency: "BYN",
    price_type: "fixed",
    stock_status: body.stock_status === "in_stock" ? "in_stock" : "on_order",
    description: typeof body.description === "string" && body.description.trim() ? body.description.trim() : null,
    is_visible: body.is_visible !== false,
  };
  const bad = checkFields({ title: row.title, sku: row.sku, category_id: row.category_id, price: row.price, description: row.description, is_visible: row.is_visible });
  if (bad) return { error: `invalid_${bad}`, status: 400 };
  try {
    const [saved] = await sb(env, "products", { method: "POST", body: JSON.stringify(row) });
    return { ok: true, id: saved.id };
  } catch {
    return { error: "save_failed", status: 502 };
  }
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
    headers: sbHeaders(env, { "content-type": file.type }),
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

// Точка входа: /api/admin/<action>. Тело — JSON с полем initData (для загрузки фото — multipart).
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
    if (action === "products/list") return json({ ok: true, products: await listProducts(env) });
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
    if (action === "photos/main") {
      const r = await setMainPhoto(env, body);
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
