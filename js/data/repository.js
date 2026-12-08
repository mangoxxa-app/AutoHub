// Единая точка доступа к данным. Экраны обращаются ТОЛЬКО сюда.
// Чтение идёт из Supabase через REST API с публичным ключом; защиту обеспечивают правила RLS.
// Записи из клиента не выполняются вообще: заявки и избранное — через серверные функции (этап 3).

import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "../core/config.js";

async function select(table, query) {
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

export async function getModels(brandId) {
  return select("models", `select=id,name&brand_id=eq.${encodeURIComponent(brandId)}&order=sort_order.asc,name.asc`);
}

export async function getGenerations(modelId) {
  return select(
    "generations",
    `select=id,name,year_from,year_to&model_id=eq.${encodeURIComponent(modelId)}&order=sort_order.asc`
  );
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
export async function getProduct(id) {
  const rows = await select(
    "products",
    `select=id,title,description,price,currency,price_type,stock_status,category_id&id=eq.${encodeURIComponent(id)}&is_visible=eq.true&limit=1`
  );
  return rows[0] ?? null;
}

// Фото товара: главное — первым. Ссылка на публичный бакет product-photos.
export async function getProductImages(productId) {
  return select(
    "product_images",
    `select=storage_path,is_main,sort_order&product_id=eq.${encodeURIComponent(productId)}&order=is_main.desc,sort_order.asc`
  );
}

export function productPhotoUrl(storagePath) {
  return `${SUPABASE_URL}/storage/v1/object/public/product-photos/${storagePath}`;
}
