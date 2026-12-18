// Единая точка доступа к данным. Экраны обращаются ТОЛЬКО сюда.
// Чтение идёт из Supabase через REST API с публичным ключом; защиту обеспечивают правила RLS.
// Записи из клиента не выполняются вообще: заявки и избранное — через серверные функции (этап 3).

import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "../core/config.js";

// Кэш чтения в памяти: переход между вкладками не запрашивает данные заново.
// Живёт CACHE_TTL_MS; после правок в админке вызывается clearRepositoryCache().
const CACHE_TTL_MS = 10 * 60 * 1000;
const cache = new Map();

// Фоновый прогрев данных каталога: к моменту открытия каталога список уже в кэше.
export function prefetchCatalog() {
  return Promise.allSettled([getCategories(), getProductsWithSeries({}), getRates()]);
}

export function clearRepositoryCache() {
  cache.clear();
  // Тот же кэш в sessionStorage: после правок в админке его тоже сбрасываем
  try {
    Object.keys(sessionStorage).filter((k) => k.startsWith(STORE_PREFIX)).forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // хранилище недоступно — кэш только в памяти
  }
}

// Копия ответа в sessionStorage: при повторном открытии мини-приложения каталог показывается сразу, без ожидания сети
const STORE_PREFIX = "ah:";
function readStore(key) {
  try {
    const raw = sessionStorage.getItem(STORE_PREFIX + key);
    if (!raw) return null;
    const stored = JSON.parse(raw);
    return Date.now() - stored.at < CACHE_TTL_MS ? stored.rows : null;
  } catch {
    return null;
  }
}
function writeStore(key, rows) {
  try {
    sessionStorage.setItem(STORE_PREFIX + key, JSON.stringify({ at: Date.now(), rows }));
  } catch {
    // переполнено или недоступно — не страшно
  }
}

async function fetchRows(table, query) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throw new Error(`Supabase ${table}: HTTP ${response.status}`);
  }
  return response.json();
}

function select(table, query) {
  const key = `${table}?${query}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.promise;
  const stored = readStore(key);
  if (stored) {
    const promise = Promise.resolve(stored);
    cache.set(key, { at: Date.now(), promise });
    return promise;
  }
  const promise = fetchRows(table, query).then((rows) => {
    writeStore(key, rows);
    return rows;
  }).catch((error) => {
    // Ошибку не кэшируем: следующий переход попробует снова
    cache.delete(key);
    throw error;
  });
  cache.set(key, { at: Date.now(), promise });
  return promise;
}

// Категории главной и каталога, видимые покупателю, в заданном порядке.
export async function getCategories() {
  return select(
    "categories",
    "select=id,slug,title,note,image_url,sort_order&is_active=eq.true&order=sort_order.asc"
  );
}

// Подбор по автомобилю: марки → модели → поколения.
export async function getBrands() {
  return select("brands", "select=id,name&order=sort_order.asc,name.asc");
}

// Семейства модели (A4, X1, 5 серия) с кузовами. Кузов — только для BMW (E, F, G, U).
export async function getFamilies(brandId) {
  const rows = await select(
    "models",
    `select=id,name,family,generations(name,body)&brand_id=eq.${encodeURIComponent(brandId)}&order=sort_order.asc,name.asc`
  );
  const byFamily = new Map();
  for (const m of rows) {
    const family = m.family || m.name;
    if (!byFamily.has(family)) byFamily.set(family, new Set());
    const gens = m.generations?.length ? m.generations : [null];
    for (const g of gens) byFamily.get(family).add(bodyOf(g, m));
  }
  return [...byFamily].map(([family, bodies]) => ({ family, bodies: [...bodies].filter((b) => b !== "Другие") }));
}

export async function getModels(brandId) {
  return select("models", `select=id,name&brand_id=eq.${encodeURIComponent(brandId)}&order=sort_order.asc,name.asc`);
}

export async function getGenerations(modelId) {
  return select(
    "generations",
    `select=id,name,year_from,year_to&model_id=eq.${encodeURIComponent(modelId)}&order=sort_order.asc`
  );
}

// Курсы: BYN всегда 1; USD и RUB показываются, только если курс задан (больше нуля).
export async function getRates() {
  const rows = await select("currency_rates", "select=currency,rate_to_byn");
  const rates = { BYN: 1 };
  for (const r of rows) {
    const value = Number(r.rate_to_byn);
    if (value > 0) rates[r.currency] = value;
  }
  return rates;
}

// Популярные товары для главной: только видимые, новые сверху.
// Пока товаров нет, вернётся пустой список.
export async function getPopularProducts(limit = 6) {
  return select(
    "products",
    `select=id,title,price,currency,price_type,stock_status&is_visible=eq.true&order=created_at.desc&limit=${Number(limit)}`
  );
}

// Товары категории (или всех категорий), только видимые, новые сверху.
export async function getProducts({ categoryId = null, limit = 60 } = {}) {
  const filter = categoryId ? `&category_id=eq.${encodeURIComponent(categoryId)}` : "";
  return select(
    "products",
    `select=id,title,price,currency,price_type,stock_status,category_id&is_visible=eq.true${filter}&order=created_at.desc&limit=${Number(limit)}`
  );
}

// Карточка товара: описание и совместимость — отдельными запросами.
// Семейство и кузов, к которым подходит товар (один вид данных для списка и страницы товара)
function fitsOf(pairs) {
  return pairs.map((g) => ({ family: g.model.family || g.model.name, body: g.model.brand?.name === "BMW" ? bodyOf(g, g.model) : null }));
}

export async function getProductFits(productId) {
  const rows = await select(
    "product_fitment",
    `select=generation:generations(name, body, model:models(name, family, brand:brands(name)))&product_id=eq.${encodeURIComponent(productId)}`
  );
  return fitsOf(rows.map((r) => r.generation).filter((g) => g?.model));
}

export async function getProduct(id) {
  const rows = await select(
    "products",
    `select=id,sku,title,description,price,currency,price_type,stock_status,category_id,specs,lead_time_weeks&id=eq.${encodeURIComponent(id)}&is_visible=eq.true&limit=1`
  );
  return rows[0] ?? null;
}

// Определения характеристик категории (порядок задаётся sort_order)
export async function getSpecDefinitions(categoryId) {
  if (!categoryId) return [];
  return select(
    "spec_definitions",
    `select=key,label,kind,true_label,false_label&category_id=eq.${encodeURIComponent(categoryId)}&is_active=eq.true&order=sort_order.asc`
  );
}

// Порядок моделей и поколений: 5 Серия, 7 Серия… и E39, F10, F11, G30 по возрастанию
export function naturalOrder(a, b) {
  return a.localeCompare(b, "ru", { numeric: true, sensitivity: "base" });
}

// Совместимость товара: группы «марка → модели» для блока «Подходит к».
export async function getProductFitment(productId) {
  const rows = await select(
    "product_fitment",
    `select=generation:generations(model:models(name, brand:brands(name)))&product_id=eq.${encodeURIComponent(productId)}`
  );
  const byBrand = new Map();
  for (const r of rows) {
    const model = r.generation?.model;
    if (!model?.name) continue;
    const brand = model.brand?.name ?? "Другие";
    if (!byBrand.has(brand)) byBrand.set(brand, new Set());
    byBrand.get(brand).add(model.name);
  }
  return [...byBrand].map(([brand, models]) => ({ brand, models: [...models].sort(naturalOrder) }));
}

// Фото товара: главное — первым. Ссылка на публичный бакет product-photos.
export async function getProductImages(productId) {
  return select(
    "product_images",
    `select=storage_path,is_main,sort_order&product_id=eq.${encodeURIComponent(productId)}&order=is_main.desc,sort_order.asc`
  );
}

// Путь начинается с «/» — файл лежит на сайте (assets/img); иначе — публичный бакет Supabase.
export function productPhotoUrl(storagePath) {
  if (storagePath.startsWith("/") || storagePath.startsWith("http")) return storagePath;
  return `${SUPABASE_URL}/storage/v1/object/public/product-photos/${storagePath}`;
}

// Уменьшенное превью для карточек списка (экономит трафик: оригинал в среднем 240 КБ, превью — в разы меньше).
// Если у проекта не включено преобразование картинок Supabase, первая же ошибка отключает превью до конца сессии,
// и дальше грузятся оригиналы, как раньше.
const NORENDER_KEY = "ah:norender";
function thumbsOff() {
  try { return sessionStorage.getItem(NORENDER_KEY) === "1"; } catch { return false; }
}
export function thumbUrl(storagePath, width = 520) {
  const full = productPhotoUrl(storagePath);
  if (!full.startsWith(`${SUPABASE_URL}/storage/v1/object/public/`) || thumbsOff()) return full;
  return `${full.replace("/storage/v1/object/public/", "/storage/v1/render/image/public/")}?width=${width}&quality=75`;
}
if (typeof document !== "undefined") {
  document.addEventListener("error", (event) => {
    const img = event.target;
    if (img?.tagName !== "IMG" || !img.dataset.full || img.src === img.dataset.full) return;
    try { sessionStorage.setItem(NORENDER_KEY, "1"); } catch { /* хранилище недоступно */ }
    img.src = img.dataset.full;
  }, true);
}

// Кузов по названию модели: «E90» → «E», «F10» → «F», «7 серия» → «Другие».
export function seriesOf(modelName) {
  const m = /^([EFGU])\d/i.exec(String(modelName ?? ""));
  return m ? m[1].toUpperCase() : "Другие";
}

// Кузов поколения: поколение с буквой E/F/G/U (например, «5 серия» → «F») или, если букв нет, из названия модели.
export function bodyOf(generation, model) {
  if (generation?.body) return generation.body;
  const name = String(generation?.name ?? "").trim();
  return /^[EFGU]$/i.test(name) ? name.toUpperCase() : seriesOf(model?.name);
}

// Товары с группами кузовов (по совместимости). Нужно для вкладок E / F / G / U.
export async function getProductsWithSeries({ categoryId = null, ids = null, popularOnly = false, limit = 200 } = {}) {
  if (ids && !ids.length) return [];
  const filter = (categoryId ? `&category_id=eq.${encodeURIComponent(categoryId)}` : "")
    + (ids ? `&id=in.(${ids.map((id) => encodeURIComponent(id)).join(",")})` : "")
    + (popularOnly ? "&is_popular=eq.true" : "");
  const rows = await select(
    "products",
    `select=id,title,price,currency,price_type,stock_status,category_id,lead_time_weeks,product_images(storage_path,is_main,sort_order),product_fitment(generation:generations(name, body, model:models(id, name, family, brand:brands(name))))&is_visible=eq.true${filter}&order=created_at.desc&limit=${Number(limit)}`
  );
  return rows.map((p) => {
    const pairs = (p.product_fitment || []).map((f) => f.generation).filter((g) => g?.model);
    const models = pairs.map((g) => g.model);
    const photos = [...(p.product_images || [])].sort((a, b) => (b.is_main - a.is_main) || (a.sort_order - b.sort_order));
    return {
      ...p,
      image: photos[0]?.storage_path ?? null,
      // Семейство и кузов, к которым подходит товар (для фильтра «Мой авто»)
      fits: fitsOf(pairs),
      brands: [...new Set(models.map((m) => m.brand?.name).filter(Boolean))],
      series: [...new Set(pairs.filter((g) => g.model.brand?.name === "BMW").map((g) => bodyOf(g, g.model)))],
      // У остальных марок на карточке показываем модели (A4, A6 и т.д.)
      models: [...new Set(pairs.filter((g) => g.model.brand?.name !== "BMW").map((g) => g.model.family || g.model.name))],
    };
  });
}
