// Админка менеджера: товары, цены, видимость, фото, новый товар.
// Экран доступен всем по адресу #admin, но данные отдаёт только сервер менеджеру.
// Чтение и запись — через admin-api.js (сервер проверяет подпись Telegram).

import { compressImage } from "../core/image-compress.js";
import { getRates, clearRepositoryCache, naturalOrder } from "../data/repository.js";
import { setRate, setupBot } from "../data/admin-api.js";
import { getCategories, productPhotoUrl } from "../data/repository.js";
import {
  AdminError,
  createBrand,
  createModel,
  createProduct,
  deletePhoto,
  deleteProduct,
  getCatalogTree,
  isManager,
  listAdminProducts,
  setFitment,
  reorderPhotos,
  setMainPhoto,
  updateProduct,
  uploadPhoto,
} from "../data/admin-api.js";
import { escapeHtml } from "../core/dom.js";
import { setBackButton } from "../core/telegram.js";

const state = {
  editId: null, // открытый товар (страница редактирования) или null — список
  sort: "new", // new | title | price_asc | price_desc
  query: "",
  filter: "all", // all | in_stock | soon | on_order | out_of_stock | hidden | nophoto | popular
  notice: "",
  noticeKind: "",
  cache: null, // { products, categories, tree } — поиск и фильтр работают без запросов к серверу
};

const messages = {
  forbidden: "Нет доступа: этот раздел только для менеджера.",
  no_init: "Откройте приложение кнопкой бота в Telegram.",
  bad_sign: "Telegram не подтвердил вход. Закройте приложение и откройте снова.",
  config: "Сервер не настроен. Сообщите разработчику: код config.",
  invalid_price: "Цена должна быть числом от 0 до 999999.",
  invalid_title: "Название: от 3 до 200 символов.",
  invalid_sku: "Код товара: 2–40 символов, латиница, цифры и дефис.",
  invalid_category_id: "Выберите категорию.",
  invalid_description: "Описание слишком длинное (до 2000 символов).",
  invalid_name: "Название: от 2 до 60 символов.",
  invalid_brand: "Выберите марку.",
  invalid_fitment: "Не удалось сохранить совместимость. Попробуйте ещё раз.",
  invalid_is_visible: "Некорректное значение видимости.",
  file_type: "Фото должно быть JPG, PNG или WebP.",
  file_size: "Фото больше 5 МБ. Уменьшите его и попробуйте снова.",
  file: "Выберите файл фото.",
  save_failed: "Не удалось сохранить. Попробуйте ещё раз.",
  not_found: "Товар не найден — возможно, его уже удалили.",
  network: "Нет связи с сервером. Проверьте интернет.",
};

function errorText(error) {
  if (error instanceof AdminError) return messages[error.code] || messages.save_failed;
  return messages.network;
}

function money(p) {
  return p.price_type === "fixed" ? `${Number(p.price)} ${escapeHtml(p.currency)}` : "По запросу";
}

function mainPhoto(p) {
  return p.product_images?.[0] ?? null;
}

function noticeBlock() {
  if (!state.notice) return "";
  return `<p class="adm-notice adm-notice--${state.noticeKind}" role="status">${escapeHtml(state.notice)}</p>`;
}

const STOCK_LABEL = { in_stock: "в наличии", soon: "скоро в наличии", on_order: "под заказ", out_of_stock: "не в наличии" };

function specValue(p, key) {
  return (p.specs || {})[key];
}

function specsBlock(p, tree) {
  const defs = (tree.spec_definitions || []).filter((d) => d.category_id === p.category_id && d.is_active !== false);
  if (!defs.length) return "";
  return `
    <div class="adm-specs">
      <div class="adm-block-label">Характеристики</div>
      ${defs.map((d) => {
        const v = specValue(p, d.key);
        if (d.kind === "bool") {
          const cur = v === true ? "1" : v === false ? "0" : "";
          return `
            <div class="adm-spec">
              <span class="adm-spec__label">${escapeHtml(d.label)}</span>
              <div class="adm-seg adm-seg--3" data-spec-group="${escapeHtml(d.key)}" data-pid="${escapeHtml(p.id)}" data-value="${cur}">
                <button type="button" class="adm-seg__btn ${cur === "" ? "is-on" : ""}" data-spec-btn data-value="">—</button>
                <button type="button" class="adm-seg__btn ${cur === "1" ? "is-on" : ""}" data-spec-btn data-value="1">${escapeHtml(d.true_label || "Да")}</button>
                <button type="button" class="adm-seg__btn ${cur === "0" ? "is-on" : ""}" data-spec-btn data-value="0">${escapeHtml(d.false_label || "Нет")}</button>
              </div>
            </div>`;
        }
        return `
          <label class="adm-field adm-spec-text">
            <span>${escapeHtml(d.label)}</span>
            <input type="text" maxlength="200" value="${escapeHtml(v ?? "")}" data-spec-text="${escapeHtml(d.key)}" data-pid="${escapeHtml(p.id)}">
          </label>`;
      }).join("")}
    </div>`;
}

function productCard(p, categories, tree, { page = false } = {}) {
  const main = mainPhoto(p);
  const photos = p.product_images || [];
  const cat = categories.find((c) => c.id === p.category_id);
  const seg = (value, label, on) => `<button type="button" class="adm-seg__btn ${on ? "is-on" : ""}" data-stock="${escapeHtml(p.id)}" data-value="${value}">${label}</button>`;
  return `
    <article class="adm-card ${p.is_visible ? "" : "adm-card--off"}" data-product="${escapeHtml(p.id)}">
      ${page ? "" : `
      <div class="adm-card__head">
        <label class="adm-select" title="Выбрать для массового изменения"><input type="checkbox" data-select="${escapeHtml(p.id)}" ${state.selected?.has(p.id) ? "checked" : ""}></label>
        ${main
          ? `<img class="adm-thumb" src="${escapeHtml(productPhotoUrl(main.storage_path))}" alt="" loading="lazy">`
          : `<div class="adm-thumb adm-thumb--empty" aria-hidden="true">нет фото</div>`}
        <div class="adm-card__meta">
          <strong>${escapeHtml(p.title)}</strong>
          <small class="muted">${escapeHtml(p.sku)}${cat ? ` · ${escapeHtml(cat.title)}` : ""} · ${money(p)}</small>
          <div class="adm-badges">
            ${p.is_visible ? "" : `<span class="adm-badge adm-badge--off">Скрыт</span>`}
            ${p.is_popular ? `<span class="adm-badge">Популярный</span>` : ""}
          </div>
        </div>
      </div>
      `}
      <div class="adm-block-label">Наличие</div>
      <div class="adm-seg">
        ${seg("in_stock", "В наличии", p.stock_status === "in_stock")}
        ${seg("soon", "Скоро в наличии", p.stock_status === "soon")}
        ${seg("on_order", "Под заказ", p.stock_status === "on_order")}
        ${seg("out_of_stock", "Не в наличии", p.stock_status === "out_of_stock")}
      </div>

      <div class="adm-row adm-row--quick">
        <button class="btn btn--ghost btn--small" type="button" data-toggle="${escapeHtml(p.id)}" data-visible="${p.is_visible ? "1" : "0"}">
          ${p.is_visible ? "Скрыть из каталога" : "Показать в каталоге"}
        </button>
        <button class="btn btn--ghost btn--small" type="button" data-popular="${escapeHtml(p.id)}" data-on="${p.is_popular ? "1" : "0"}">
          ${p.is_popular ? "Убрать из популярных" : "В популярные"}
        </button>
      </div>

      ${specsBlock(p, tree)}

      <details class="adm-section" data-key="edit-${escapeHtml(p.id)}" ${page ? "open" : ""}>
        <summary>Название и цена</summary>
        <div class="adm-edit" data-edit-for="${escapeHtml(p.id)}">
          <label class="adm-field"><span>Название</span>
            <input type="text" maxlength="200" value="${escapeHtml(p.title ?? "")}" data-title-input="${escapeHtml(p.id)}"></label>
          <label class="adm-field"><span>Цена, BYN</span>
            <input type="number" min="0" step="1" inputmode="numeric" value="${escapeHtml(p.price ?? "")}" data-price-input="${escapeHtml(p.id)}"></label>
          <label class="adm-field"><span>Срок поставки, недель (для «Под заказ», необязательно)</span>
            <input type="number" min="1" max="52" step="1" inputmode="numeric" value="${escapeHtml(p.lead_time_weeks ?? "")}" data-lead-input="${escapeHtml(p.id)}"></label>
        </div>
      </details>

      <details class="adm-section" data-key="desc-${escapeHtml(p.id)}" ${p.description ? "open" : ""}>
        <summary>Описание${p.description ? "" : " (необязательно)"}</summary>
        <div class="adm-edit">
          <label class="adm-field"><span>Текст для карточки товара</span>
            <textarea rows="4" maxlength="2000" data-desc-input="${escapeHtml(p.id)}">${escapeHtml(p.description ?? "")}</textarea></label>
        </div>
      </details>

      <details class="adm-section" data-key="fit-${escapeHtml(p.id)}">
        <summary>Совместимость: ${(p.fitment_ids || []).length} поколений</summary>
        <div class="adm-fit" data-fit-for="${escapeHtml(p.id)}">${fitmentBox(tree, new Set(p.fitment_ids || []), `fit-${escapeHtml(p.id)}`)}</div>
        <button class="btn btn--small" type="button" data-save-fit="${escapeHtml(p.id)}">Сохранить совместимость</button>
      </details>

      <details class="adm-section" data-key="photo-${escapeHtml(p.id)}" ${photos.length ? "" : "open"}>
        <summary>Фото: ${photos.length} (первое — главное)</summary>
        <div class="adm-photos">
          ${photos.map((ph, i) => `
            <div class="adm-photo ${ph.is_main ? "adm-photo--main" : ""}">
              <img src="${escapeHtml(productPhotoUrl(ph.storage_path))}" alt="" loading="lazy">
              <span class="adm-photo__num">${ph.is_main ? "Главное" : i + 1}</span>
              <div class="adm-photo__actions">
                ${ph.is_main ? "" : moveButtons(p, photos, ph)}
                ${ph.is_main
                  ? ""
                  : `<button type="button" class="link-btn" data-main="${escapeHtml(ph.id)}" data-product-id="${escapeHtml(p.id)}">Сделать главным</button>`}
                <button type="button" class="link-btn link-btn--danger" data-delete="${escapeHtml(ph.id)}">Удалить</button>
              </div>
            </div>`).join("")}
        </div>
        <div class="adm-photo-add">
          <button type="button" class="adm-add-photo" data-add-photo="${escapeHtml(p.id)}">+ Добавить фото</button>
          <input type="file" multiple class="adm-file" accept="image/jpeg,image/png,image/webp" data-photo-for="${escapeHtml(p.id)}" tabindex="-1" aria-hidden="true">
        </div>
      </details>

      <div class="adm-card__foot">
        <button class="btn btn--small" type="button" data-save-card="${escapeHtml(p.id)}">Сохранить текст и цену</button>
        <button class="btn btn--ghost btn--small" type="button" data-duplicate="${escapeHtml(p.id)}">Создать похожий</button>
        ${p.is_visible ? "" : `<button class="btn btn--ghost btn--small adm-danger" type="button" data-delete-product="${escapeHtml(p.id)}">Удалить навсегда</button>`}
        <span class="adm-card__status" data-status="${escapeHtml(p.id)}" role="status"></span>
      </div>
    </article>`;
}

// Последняя категория запоминается на устройстве: при добавлении похожих товаров не выбираем её каждый раз
const LAST_CAT_KEY = "adm-last-category";
function lastCategory() {
  try { return localStorage.getItem(LAST_CAT_KEY) || ""; } catch { return ""; }
}
function rememberCategory(id) {
  try { localStorage.setItem(LAST_CAT_KEY, id); } catch { /* хранилище недоступно */ }
}

// Шаблон «Рули»: общие характеристики, которые одинаковы у всех рулей; остальное — на карточке
const CATEGORY_TEMPLATES = { steering: { material: "Кожзам", condition: "Новое" } };
function templateSpecs(categories, categoryId) {
  const slug = categories.find((c) => c.id === categoryId)?.slug;
  return CATEGORY_TEMPLATES[slug] ? { ...CATEGORY_TEMPLATES[slug] } : {};
}

// Что не заполнено у товара: видно в списке и на странице, чтобы не пропустить
function gaps(p) {
  const out = [];
  if (!(p.product_images || []).length) out.push("нет фото");
  if (p.price === null || p.price === undefined || p.price === "") out.push("нет цены");
  if (!p.category_id) out.push("нет категории");
  return out;
}

// Кнопки порядка фото: только среди второстепенных; главное всегда первое
function moveButtons(p, photos, ph) {
  const rest = photos.filter((x) => !x.is_main);
  const k = rest.indexOf(ph);
  const pid = escapeHtml(p.id);
  const id = escapeHtml(ph.id);
  return `<button type="button" class="link-btn" data-move="${id}" data-product-id="${pid}" data-dir="-1" ${k <= 0 ? "disabled" : ""} aria-label="Раньше">←</button>
          <button type="button" class="link-btn" data-move="${id}" data-product-id="${pid}" data-dir="1" ${k >= rest.length - 1 ? "disabled" : ""} aria-label="Позже">→</button>`;
}

function newProductForm(categories, tree) {
  const last = lastCategory();
  const options = categories.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === last ? "selected" : ""}>${escapeHtml(c.title)}</option>`).join("");
  return `
    <details class="adm-new" data-key="new">
      <summary class="btn btn--small">+ Новый товар</summary>
      <form class="lead-form" data-new-product novalidate>
        <label class="field"><span>Название</span><input name="title" maxlength="200" required></label>
        <label class="field"><span>Категория</span>
          <select name="category_id" required><option value="">Выберите</option>${options}</select>
        </label>
        <label class="field"><span>Цена, BYN</span><input name="price" type="number" min="0" step="1" inputmode="numeric" required></label>
        <p class="muted small">Для «Рули» материал «Кожзам» и состояние «Новое» заполнятся сами.</p>
        <button class="btn" type="submit">Создать товар</button>
        <p class="lead-status" data-new-status role="status" aria-live="polite"></p>
      </form>
    </details>`;
}

// Совместимость: модели сгруппированы по маркам, отмечаем поколения (у большинства моделей оно одно)
function fitmentBox(tree, selected, fieldName) {
  if (!tree.brands.length) return `<p class="muted small">Марок пока нет. Добавьте их в разделе «Марки и модели».</p>`;
  return tree.brands.map((brand) => {
    const models = tree.models.filter((m) => m.brand_id === brand.id).sort((a, b) => naturalOrder(a.name, b.name));
    if (!models.length) return "";
    const picked = models.reduce((n, m) => n + tree.generations.filter((g) => g.model_id === m.id && selected.has(g.id)).length, 0);
    return `
      <details class="adm-fit__brand">
        <summary>${escapeHtml(brand.name)}${picked ? ` · выбрано: ${picked}` : ""}</summary>
        ${models.map((m) => {
          // Одна галочка на модель (у BMW — на кузов E/F/G): годы в списке не показываем
          const isBmw = brand.name === "BMW";
          const groups = new Map();
          for (const g of tree.generations.filter((x) => x.model_id === m.id)) {
            const key = isBmw ? (g.body || g.name) : "all";
            if (!groups.has(key)) groups.set(key, { label: isBmw ? `${m.name} · ${key}` : m.name, ids: [] });
            groups.get(key).ids.push(g.id);
          }
          return [...groups.values()]
            .sort((a, b) => naturalOrder(a.label, b.label))
            .map((gr) => `
            <label class="adm-check">
              <input type="checkbox" name="${fieldName}" value="${escapeHtml(gr.ids.join(","))}" ${gr.ids.some((id) => selected.has(id)) ? "checked" : ""}>
              <span>${escapeHtml(gr.label)}</span>
            </label>`).join("");
        }).join("")}
      </details>`;
  }).join("");
}

function fitmentSelectedFor(product, tree) {
  // Текущая совместимость товара — по поколениям, через дерево моделей
  return new Set((product.fitment_ids || []));
}

// Курсы USD и RUB к BYN: вводит менеджер, в каталоге покупатель видит валюту, если курс задан
async function ratesBlock() {
  const rates = await getRates().catch(() => ({ BYN: 1 }));
  const field = (c) => `
    <form class="adm-rate" data-rate="${c}">
      <label>1 ${c} = … BYN (например, ${c === "USD" ? "3,25" : "0,0370"})
        <input type="number" step="0.0001" min="0" inputmode="decimal" name="rate" value="${rates[c] ? rates[c] : ""}" placeholder="не задан">
      </label>
      <button class="btn btn--small" type="submit">Сохранить курс</button>
    </form>`;
  return `
    <section class="adm-block">
      <h2>Курсы валют</h2>
      <p class="muted small">Если курс не задан, валюта в каталоге не показывается.</p>
      ${field("USD")}${field("RUB")}
    </section>`;
}

function brandModelBlock(tree) {
  const brandOptions = tree.brands.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join("");
  return `
    <details class="adm-new" data-key="brands">
      <summary class="btn btn--small btn--ghost">Марки и модели</summary>
      <form class="lead-form" data-new-brand novalidate>
        <label class="field"><span>Новая марка</span><input name="name" maxlength="60" placeholder="Audi" required></label>
        <button class="btn btn--small" type="submit">Добавить марку</button>
        <p class="lead-status" data-brand-status role="status" aria-live="polite"></p>
      </form>
      <form class="lead-form" data-new-model novalidate>
        <label class="field"><span>Марка</span><select name="brand_id" required><option value="">Выберите</option>${brandOptions}</select></label>
        <label class="field"><span>Новая модель или серия</span><input name="name" maxlength="60" placeholder="A6 C7 или E90" required></label>
        <button class="btn btn--small" type="submit">Добавить модель</button>
        <p class="lead-status" data-model-status role="status" aria-live="polite"></p>
      </form>
    </details>`;
}

const STOCK_SHORT = { in_stock: "В наличии", soon: "Скоро", on_order: "Под заказ", out_of_stock: "Нет в наличии" };

// Текст совместимости для поиска: «BMW 5 серия», «Audi A4» (поколения не важны)
function fitIndex(tree) {
  const models = new Map(tree.models.map((m) => [m.id, m]));
  const brands = new Map(tree.brands.map((b) => [b.id, b]));
  const idx = new Map();
  for (const g of tree.generations) {
    const m = models.get(g.model_id);
    const b = m && brands.get(m.brand_id);
    idx.set(g.id, `${b ? b.name : ""} ${m ? m.name : ""}`);
  }
  return idx;
}

function filtered(products, fit, categories) {
  const q = state.query.trim().toLowerCase();
  const list = products.filter((p) => {
    const f = state.filter;
    if (f === "hidden" && p.is_visible) return false;
    if (f === "nophoto" && (p.product_images || []).length) return false;
    if (f === "popular" && !p.is_popular) return false;
    if (["in_stock", "soon", "on_order", "out_of_stock"].includes(f) && p.stock_status !== f) return false;
    if (!q) return true;
    const cat = categories.find((c) => c.id === p.category_id);
    const hay = [p.title, p.sku, cat ? cat.title : "", ...(p.fitment_ids || []).map((id) => fit.get(id) || "")].join(" ").toLowerCase();
    return hay.includes(q);
  });
  const price = (p) => Number(p.price) || 0;
  if (state.sort === "title") list.sort((a, b) => naturalOrder(a.title, b.title));
  if (state.sort === "recent") list.sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
  if (state.sort === "price_asc") list.sort((a, b) => price(a) - price(b));
  if (state.sort === "price_desc") list.sort((a, b) => price(b) - price(a));
  return list;
}

// Строка товара: миниатюра, название, артикул, цена, статус, видимость. Нажатие — открыть редактирование
function itemHtml(p) {
  const main = mainPhoto(p);
  const id = escapeHtml(p.id);
  return `
    <div class="adm-item ${p.is_visible ? "" : "adm-item--off"}">
      <label class="adm-select" title="Выбрать для массового изменения"><input type="checkbox" data-select="${id}" ${state.selected?.has(p.id) ? "checked" : ""}></label>
      <button type="button" class="adm-item__open" data-edit="${id}">
        ${main
          ? `<img class="adm-item__thumb" src="${escapeHtml(productPhotoUrl(main.storage_path))}" alt="" loading="lazy">`
          : `<span class="adm-item__thumb adm-item__thumb--empty">нет фото</span>`}
        <span class="adm-item__text">
          <strong>${escapeHtml(p.title)}</strong>
          <small>${escapeHtml(p.sku)} · ${money(p)}</small>
          ${gaps(p).length ? `<em class="adm-item__warn">⚠ ${gaps(p).join(", ")}</em>` : ""}
        </span>
        <span class="adm-item__stock">${STOCK_SHORT[p.stock_status] || ""}</span>
      </button>
      <button type="button" class="adm-item__eye" data-toggle="${id}" data-visible="${p.is_visible ? "1" : "0"}">${p.is_visible ? "Видим" : "Скрыт"}</button>
    </div>`;
}

// Список по категориям (при сортировке — одним списком)
function listHtml() {
  const { products, categories, tree } = state.cache;
  const list = filtered(products, fitIndex(tree), categories);
  if (!list.length) return `<p class="muted">Товаров по этому фильтру нет.</p>`;
  if (state.sort !== "new") return list.map(itemHtml).join("");
  const groups = new Map();
  for (const p of list) {
    if (!groups.has(p.category_id)) groups.set(p.category_id, []);
    groups.get(p.category_id).push(p);
  }
  return [...groups].map(([catId, items]) => {
    const cat = categories.find((c) => c.id === catId);
    return `
      <section class="adm-group">
        <h3 class="adm-group__title">${escapeHtml(cat ? cat.title : "Без категории")} <span>${items.length}</span></h3>
        ${items.map(itemHtml).join("")}
      </section>`;
  }).join("");
}

const FILTERS = [["all", "Все"], ["in_stock", "В наличии"], ["soon", "Скоро"], ["on_order", "Под заказ"], ["out_of_stock", "Нет"], ["hidden", "Черновики"], ["nophoto", "Без фото"], ["popular", "Популярные"]];
function filtersHtml(products) {
  const count = {
    all: products.length,
    in_stock: products.filter((p) => p.stock_status === "in_stock").length,
    soon: products.filter((p) => p.stock_status === "soon").length,
    on_order: products.filter((p) => p.stock_status === "on_order").length,
    out_of_stock: products.filter((p) => p.stock_status === "out_of_stock").length,
    hidden: products.filter((p) => !p.is_visible).length,
    nophoto: products.filter((p) => !(p.product_images || []).length).length,
    popular: products.filter((p) => p.is_popular).length,
  };
  return `<div class="adm-filters">${FILTERS.map(([key, label]) =>
    `<button type="button" class="adm-filter ${state.filter === key ? "is-on" : ""}" data-filter="${key}">${label} <span>${count[key]}</span></button>`).join("")}</div>`;
}

// Страница товара: шапка всегда показывает, какой товар открыт
function editPage(p, categories, tree) {
  const main = mainPhoto(p);
  return `
    <div class="adm-edit-head">
      <button type="button" class="btn btn--ghost btn--small" data-back-list>← К списку</button>
      <span class="adm-dirty" data-dirty hidden>Есть несохранённые изменения</span>
    </div>
    <div class="adm-open-product">
      ${main
        ? `<img class="adm-open-product__thumb" src="${escapeHtml(productPhotoUrl(main.storage_path))}" alt="" loading="lazy">`
        : `<span class="adm-open-product__thumb adm-item__thumb--empty">нет фото</span>`}
      <div class="adm-open-product__text">
        <strong>${escapeHtml(p.title)}</strong>
        <small>${escapeHtml(p.sku)} · ${money(p)}</small>
        ${gaps(p).length ? `<em class="adm-item__warn">⚠ ${gaps(p).join(", ")}</em>` : ""}
      </div>
    </div>
    <div class="adm-edit-page">${productCard(p, categories, tree, { page: true })}</div>`;
}

async function page() {
  if (!(await isManager())) {
    return `<h1>Управление</h1><p class="muted">${messages.forbidden}</p>`;
  }
  const [products, categories, tree] = await Promise.all([listAdminProducts(), getCategories(), getCatalogTree()]);
  state.cache = { products, categories, tree };
  const editing = state.editId && products.find((p) => p.id === state.editId);
  if (editing) return editPage(editing, categories, tree);
  state.editId = null;
  const hidden = products.filter((p) => !p.is_visible).length;
  return `
    <h1>Товары</h1>
    <p class="muted small">Всего: ${products.length} · скрыто: ${hidden}</p>
    ${noticeBlock()}
    ${newProductForm(categories, tree)}
    <div class="adm-tools">
      <input class="adm-search" type="search" placeholder="Поиск: название, код, BMW, A4, категория" value="${escapeHtml(state.query)}" data-search>
      <select class="adm-sort" data-sort>
        <option value="new" ${state.sort === "new" ? "selected" : ""}>Сначала новые</option>
        <option value="recent" ${state.sort === "recent" ? "selected" : ""}>Недавно изменённые</option>
        <option value="title" ${state.sort === "title" ? "selected" : ""}>По названию</option>
        <option value="price_asc" ${state.sort === "price_asc" ? "selected" : ""}>Дешевле</option>
        <option value="price_desc" ${state.sort === "price_desc" ? "selected" : ""}>Дороже</option>
      </select>
    </div>
    ${filtersHtml(products)}
    <div class="adm-list">${listHtml()}</div>
    <details class="adm-new" data-key="settings">
      <summary class="btn btn--ghost btn--small">Настройки: марки, бот, курсы</summary>
      ${brandModelBlock(tree)}
      <div class="adm-box"><button type="button" class="adm-bot" data-bot-setup>Настроить бота (кнопка «Старт»)</button></div>
      ${await ratesBlock()}
    </details>`;
}

function setNotice(kind, text) {
  state.notice = text;
  state.noticeKind = kind;
}

export default {
  theme: "dark",

  async render() {
    try {
      return await page();
    } catch (error) {
      console.error(error);
      return `<h1>Управление</h1><p class="muted">${errorText(error)}</p>`;
    }
  },

  async mount(root) {
    // Админка меняет данные на сервере: сбрасываем кэш чтения, чтобы каталог показал свежее
    clearRepositoryCache();
    if (root.dataset.adminWired) return;
    root.dataset.adminWired = "1";

    // Перерисовка сохраняет открытые формы (новый товар, марки, совместимость)
    const refresh = async () => {
      const y = window.scrollY;
      const open = new Set([...root.querySelectorAll("details[open][data-key]")].map((d) => d.dataset.key));
      root.innerHTML = await this.render();
      root.querySelectorAll("details[data-key]").forEach((d) => {
        if (open.has(d.dataset.key)) d.open = true;
      });
      // Остаёмся на том же месте, где были (не прыгаем вверх после сохранения или загрузки фото)
      window.scrollTo(0, y);
      // Системная кнопка «Назад» в Telegram: из товара — к списку, из списка — выход (как обычно)
      setBackButton(state.editId ? () => root.querySelector("[data-back-list]")?.click() : null);
    };

    // Поиск: перерисовываем только список из кеша, без запросов и без потери фокуса
    root.addEventListener("input", (event) => {
      // Несохранённые правки в открытом товаре
      if (event.target.closest(".adm-edit-page") && !state.dirty) {
        state.dirty = true;
        root.querySelector("[data-dirty]")?.removeAttribute("hidden");
      }
      if (event.target.matches("[data-search]") && state.cache) {
        state.query = event.target.value;
        root.querySelector(".adm-list").innerHTML = listHtml();
      }
    });

    // Быстрые действия: сохраняются сразу, карточка обновляется на месте (без перерисовки страницы)
    const cardById = (id) => state.cache?.products.find((x) => x.id === id);
    const cardStatus = (id, text, kind = "ok") => {
      const el = root.querySelector(`[data-status="${CSS.escape(id)}"]`);
      if (el) {
        el.textContent = text;
        el.dataset.kind = kind;
      } else {
        setNotice(kind, text);
      }
    };
    const rerenderCard = (id) => {
      const el = root.querySelector(`[data-product="${CSS.escape(id)}"]`);
      const p = cardById(id);
      if (!el || !p) return refresh();
      const open = new Set([...el.querySelectorAll("details[open][data-key]")].map((d) => d.dataset.key));
      const tmp = document.createElement("div");
      tmp.innerHTML = productCard(p, state.cache.categories, state.cache.tree, { page: true }).trim();
      const next = tmp.firstElementChild;
      // Быстрое действие (наличие, видимость) не должно стирать несохранённый текст
      ["data-title-input", "data-price-input", "data-desc-input"].forEach((attr) => {
        const from = el.querySelector(`[${attr}="${CSS.escape(id)}"]`);
        const to = next.querySelector(`[${attr}="${CSS.escape(id)}"]`);
        if (from && to) to.value = from.value;
      });
      next.querySelectorAll("details[data-key]").forEach((d) => {
        if (open.has(d.dataset.key)) d.open = true;
      });
      el.replaceWith(next);
    };
    // Отмена последнего безопасного действия (наличие, видимость): 8 секунд
    let undoTimer = null;
    const showUndo = (text, id, prev) => {
      document.querySelector(".adm-undo")?.remove();
      clearTimeout(undoTimer);
      const bar = document.createElement("div");
      bar.className = "adm-undo";
      bar.innerHTML = `<span>${escapeHtml(text)}</span><button type="button" class="btn btn--small" data-undo-now>Отменить</button>`;
      bar.querySelector("[data-undo-now]").addEventListener("click", async () => {
        bar.remove();
        clearTimeout(undoTimer);
        try {
          await updateProduct(id, prev);
          const p = cardById(id);
          if (p) Object.assign(p, prev);
          rerenderCard(id);
          setNotice("ok", "Отменено");
        } catch (error) {
          setNotice("error", errorText(error));
          refresh();
        }
      });
      document.body.append(bar);
      undoTimer = setTimeout(() => bar.remove(), 8000);
    };
    const quickSave = async (id, fields, okText, undoable = false) => {
      const before = cardById(id);
      const prev = undoable && before ? Object.fromEntries(Object.keys(fields).map((k) => [k, before[k]])) : null;
      try {
        await updateProduct(id, fields);
        const p = cardById(id);
        if (p) Object.assign(p, fields);
        rerenderCard(id);
        cardStatus(id, okText);
        if (prev) showUndo(okText, id, prev);
      } catch (error) {
        cardStatus(id, errorText(error), "error");
      }
    };
    const collectSpecs = (pid) => {
      const specs = {};
      root.querySelectorAll(`[data-spec-group][data-pid="${CSS.escape(pid)}"]`).forEach((g) => {
        if (g.dataset.value === "1") specs[g.dataset.specGroup] = true;
        else if (g.dataset.value === "0") specs[g.dataset.specGroup] = false;
      });
      root.querySelectorAll(`[data-spec-text][data-pid="${CSS.escape(pid)}"]`).forEach((i) => {
        const v = i.value.trim();
        if (v) specs[i.dataset.specText] = v;
      });
      return specs;
    };
    // Копия товара: категория, цена, наличие и характеристики; скрытая, чтобы сначала доделать фото и название
    const duplicateCard = async (id) => {
      const p = cardById(id);
      if (!p) return;
      const withPhotos = (p.product_images || []).length > 0 && confirm("Скопировать и фото тоже?");
      const sku = `${p.sku}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`.slice(0, 40);
      cardStatus(id, "Создаём копию…");
      try {
        // Копия — новый товар: правки в ней не меняют оригинал
        const created = await createProduct({
          title: `${p.title} (копия)`.slice(0, 200),
          sku,
          category_id: p.category_id,
          price: p.price,
          stock_status: p.stock_status,
          is_visible: false,
          specs: p.specs || {},
        });
        if ((p.fitment_ids || []).length) await setFitment(created.id, p.fitment_ids);
        if (withPhotos) {
          for (const img of p.product_images || []) {
            const blob = await fetch(productPhotoUrl(img.storage_path)).then((r) => r.blob());
            await uploadPhoto(created.id, new File([blob], "photo.jpg", { type: blob.type || "image/jpeg" }));
          }
        }
        await refresh();
        const el = root.querySelector(`[data-product="${CSS.escape(created.id)}"]`);
        if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
        // Сразу открываем название копии, чтобы поправить его за один шаг
        root.querySelector(`[data-title-input="${CSS.escape(created.id)}"]`)?.focus();
        cardStatus(created.id, "Копия создана, скрыта из каталога. Поправьте название и цену, потом покажите.");
      } catch (error) {
        cardStatus(id, errorText(error), "error");
      }
    };

    const saveCard = async (id) => {
      const p = cardById(id);
      const title = root.querySelector(`[data-title-input="${CSS.escape(id)}"]`).value.trim();
      const priceRaw = root.querySelector(`[data-price-input="${CSS.escape(id)}"]`).value;
      if (title.length < 3) return cardStatus(id, "Название — не короче 3 символов", "error");
      const description = root.querySelector(`[data-desc-input="${CSS.escape(id)}"]`)?.value.trim() || null;
      const leadRaw = root.querySelector(`[data-lead-input="${CSS.escape(id)}"]`)?.value.trim() ?? "";
      const lead = leadRaw === "" ? null : Number(leadRaw);
      if (lead !== null && !(Number.isInteger(lead) && lead >= 1 && lead <= 52)) return cardStatus(id, "Срок — целое число недель от 1 до 52", "error");
      const fields = { title, specs: collectSpecs(id), description, lead_time_weeks: lead };
      if (priceRaw !== "") {
        const price = Number(priceRaw);
        if (!(price >= 0 && price < 1e6)) return cardStatus(id, messages.invalid_price, "error");
        fields.price = price;
      }
      try {
        await updateProduct(id, fields);
        Object.assign(p, { title, specs: fields.specs, description, lead_time_weeks: lead });
        if (fields.price !== undefined) Object.assign(p, { price: fields.price, price_type: "fixed" });
        // Полная перерисовка: шапка страницы и статус несохранённых правок обновляются вместе с карточкой
        state.dirty = false;
        await refresh();
        setNotice("ok", "Сохранено");
      } catch (error) {
        cardStatus(id, errorText(error), "error");
      }
    };

    // Массовое изменение: выбираем товары галочками, применяем статус или характеристику разом
    state.selected = new Set();
    let bar = document.getElementById("adm-bulk");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "adm-bulk";
      bar.className = "adm-bulk";
      bar.hidden = true;
      document.body.appendChild(bar);
    }
    const bulkDefs = () => (state.cache?.tree?.spec_definitions || []).filter((d) => d.kind === "bool");
    const renderBulk = () => {
      const n = state.selected.size;
      bar.hidden = n === 0;
      // Панель закрывает низ экрана: даём запас, чтобы последние строки были видны
      root.style.paddingBottom = n ? "340px" : "";
      if (n === 0) return;
      const defs = [...new Map(bulkDefs().map((d) => [d.key, d])).values()];
      bar.innerHTML = `
        <div class="adm-bulk__count"><strong>Выбрано: ${n}</strong>
          <button type="button" class="link-btn" data-bulk-clear>Снять выбор</button></div>
        <div class="adm-bulk__row">
          <select data-bulk-stock>
            <option value="">Статус наличия…</option>
            <option value="in_stock">В наличии</option>
            <option value="soon">Скоро в наличии</option>
            <option value="on_order">Под заказ</option>
            <option value="out_of_stock">Не в наличии</option>
          </select>
          <button type="button" class="btn btn--small" data-bulk-apply="stock">Применить</button>
        </div>
        <div class="adm-bulk__row">
          <select data-bulk-vis>
            <option value="">Видимость…</option>
            <option value="show">Показать в каталоге</option>
            <option value="hide">Скрыть</option>
          </select>
          <button type="button" class="btn btn--small" data-bulk-apply="vis">Применить</button>
        </div>
        <div class="adm-bulk__row">
          <select data-bulk-key>
            <option value="">Характеристика…</option>
            ${defs.map((d) => `<option value="${escapeHtml(d.key)}">${escapeHtml(d.label)}</option>`).join("")}
          </select>
          <select data-bulk-value>
            <option value="">— не указано</option>
            <option value="1">Да</option>
            <option value="0">Нет</option>
          </select>
          <button type="button" class="btn btn--small" data-bulk-apply="spec">Применить</button>
        </div>
        <div class="adm-bulk__row">
          <button type="button" class="btn btn--small adm-danger" data-bulk-apply="delete">Удалить скрытые</button>
        </div>
        <div class="adm-bulk__status" data-bulk-status></div>`;
      // подписи для да/нет берём из выбранной характеристики
      const keySel = bar.querySelector("[data-bulk-key]");
      const valSel = bar.querySelector("[data-bulk-value]");
      const fillLabels = () => {
        const d = defs.find((x) => x.key === keySel.value);
        if (!d) return;
        valSel.querySelector('[value="1"]').textContent = d.true_label || "Да";
        valSel.querySelector('[value="0"]').textContent = d.false_label || "Нет";
      };
      keySel.addEventListener("change", fillLabels);
    };
    const bulkStatus = (text) => {
      const el = bar.querySelector("[data-bulk-status]");
      if (el) el.textContent = text;
    };
    const applyBulk = async (kind) => {
      const ids = [...state.selected];
      // Удаление только у скрытых товаров; видимые пропускаем (сервер тоже не удалит видимый)
      if (kind === "delete") {
        const targets = ids.map(cardById).filter((p) => p && !p.is_visible);
        if (!targets.length) return bulkStatus("Среди выбранных нет скрытых товаров — удалять можно только скрытые");
        const skipped = ids.length - targets.length;
        if (!confirm(`Удалить навсегда ${targets.length} скрытых товаров? Фото и совместимость тоже удалятся.${skipped ? ` Видимые (${skipped}) не тронем.` : ""}`)) return;
        let failed = 0;
        for (const p of targets) {
          try {
            await deleteProduct(p.id);
          } catch {
            failed += 1;
          }
        }
        clearRepositoryCache();
        state.selected.clear();
        setNotice(failed ? "error" : "ok", failed ? `Не удалось удалить: ${failed}` : `Удалено: ${targets.length - failed}`);
        return refresh();
      }
      let done = 0;
      let skipped = 0;
      let failed = 0;
      const stockVal = bar.querySelector("[data-bulk-stock]").value;
      const visVal = bar.querySelector("[data-bulk-vis]").value;
      if (kind === "vis" && !visVal) return bulkStatus("Выберите видимость");
      const key = bar.querySelector("[data-bulk-key]").value;
      const val = bar.querySelector("[data-bulk-value]").value;
      if (kind === "stock" && !stockVal) return bulkStatus("Выберите статус");
      if (kind === "spec" && !key) return bulkStatus("Выберите характеристику");
      for (const [i, id] of ids.entries()) {
        const p = cardById(id);
        if (!p) continue;
        let fields;
        if (kind === "stock") {
          fields = { stock_status: stockVal };
        } else if (kind === "vis") {
          fields = { is_visible: visVal === "show" };
        } else {
          const def = (state.cache.tree.spec_definitions || []).find((d) => d.key === key && d.category_id === p.category_id);
          if (!def) {
            skipped++;
            continue;
          }
          const specs = { ...(p.specs || {}) };
          if (val === "") delete specs[key];
          else specs[key] = val === "1";
          fields = { specs };
        }
        bulkStatus(`Сохраняем ${i + 1} из ${ids.length}…`);
        try {
          await updateProduct(id, fields);
          Object.assign(p, fields);
          done++;
        } catch {
          failed++;
        }
      }
      ids.forEach((id) => rerenderCard(id));
      bulkStatus(`Готово: ${done}${skipped ? `, пропущено (нет такой характеристики в категории): ${skipped}` : ""}${failed ? `, ошибок: ${failed}` : ""}`);
    };
    bar.addEventListener("click", (event) => {
      const b = event.target.closest("button");
      if (!b) return;
      if ("bulkClear" in b.dataset) {
        state.selected.clear();
        root.querySelectorAll("[data-select]").forEach((c) => (c.checked = false));
        return renderBulk();
      }
      if (b.dataset.bulkApply) applyBulk(b.dataset.bulkApply);
    });
    state.renderBulk = renderBulk;

    root.addEventListener("change", async (event) => {
      if (event.target.matches("[data-sort]")) {
        state.sort = event.target.value;
        root.querySelector(".adm-list").innerHTML = listHtml();
        return;
      }
      const t = event.target;
      if (t.matches("[data-select]")) {
        if (t.checked) state.selected.add(t.dataset.select);
        else state.selected.delete(t.dataset.select);
        return renderBulk();
      }

      if (t.matches("[data-photo-for]") && t.files?.[0]) {
        // Берём файл и id сразу: перерисовка карточки удаляет input и может сбросить файл
        const productId = t.dataset.photoFor;
        const files = [...t.files];
        t.value = "";
        let done = 0;
        try {
          for (const [i, original] of files.entries()) {
            setNotice("info", `Загружаем фото ${i + 1} из ${files.length}…`);
            await uploadPhoto(productId, await compressImage(original));
            done++;
          }
          setNotice("ok", `Фото добавлено: ${done}`);
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }
    });

    root.addEventListener("click", async (event) => {
      const btn = event.target.closest("button");
      if (!btn) return;

      if ("specBtn" in btn.dataset) {
        const group = btn.closest("[data-spec-group]");
        group.dataset.value = btn.dataset.value;
        group.querySelectorAll("[data-spec-btn]").forEach((b) => b.classList.toggle("is-on", b === btn));
        return quickSave(group.dataset.pid, { specs: collectSpecs(group.dataset.pid) }, "Сохранено");
      }
      if (btn.dataset.filter) {
        state.filter = btn.dataset.filter;
        root.querySelectorAll("[data-filter]").forEach((b) => b.classList.toggle("is-on", b === btn));
        root.querySelector(".adm-list").innerHTML = listHtml();
        return;
      }
      if (btn.dataset.stock) {
        return quickSave(btn.dataset.stock, { stock_status: btn.dataset.value }, STOCK_LABEL[btn.dataset.value] ? `Отмечено: ${STOCK_LABEL[btn.dataset.value]}` : "Сохранено", true);
      }
      if (btn.dataset.toggle) {
        const visible = btn.dataset.visible !== "1";
        return quickSave(btn.dataset.toggle, { is_visible: visible }, visible ? "Показан в каталоге" : "Скрыт из каталога", true);
      }
      if (btn.dataset.popular) {
        const on = btn.dataset.on !== "1";
        return quickSave(btn.dataset.popular, { is_popular: on }, on ? "В популярных на главной" : "Убран из популярных");
      }
      if (btn.dataset.saveCard) {
        return saveCard(btn.dataset.saveCard);
      }
      if (btn.dataset.duplicate) {
        return duplicateCard(btn.dataset.duplicate);
      }

      if (btn.dataset.stock) {
        const value = btn.dataset.value;
        try {
          await updateProduct(btn.dataset.stock, { stock_status: value });
          setNotice("ok", value === "in_stock" ? "Отмечено: в наличии" : "Отмечено: под заказ");
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }

      if (btn.dataset.saveTitle) {
        const input = root.querySelector(`[data-title-input="${btn.dataset.saveTitle}"]`);
        const title = input.value.trim();
        if (title.length < 2 || title.length > 200) {
          setNotice("error", "Название от 2 до 200 символов");
          return refresh();
        }
        try {
          await updateProduct(btn.dataset.saveTitle, { title });
          setNotice("ok", "Название сохранено");
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }

      if (btn.dataset.savePrice) {
        const input = root.querySelector(`[data-price-input="${btn.dataset.savePrice}"]`);
        const price = Number(input.value);
        if (input.value === "" || !(price >= 0 && price < 1e6)) {
          setNotice("error", messages.invalid_price);
          return refresh();
        }
        try {
          await updateProduct(btn.dataset.savePrice, { price });
          setNotice("ok", "Цена сохранена");
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }

      if (btn.dataset.saveFit) {
        const box = root.querySelector(`[data-fit-for="${btn.dataset.saveFit}"]`);
        const ids = [...box.querySelectorAll("input[type=checkbox]:checked")].flatMap((i) => i.value.split(","));
        try {
          await setFitment(btn.dataset.saveFit, ids);
          setNotice("ok", "Совместимость сохранена");
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }

      if (btn.dataset.popular) {
        const on = btn.dataset.on !== "1";
        try {
          await updateProduct(btn.dataset.popular, { is_popular: on });
          setNotice("ok", on ? "Товар в популярных на главной" : "Товар убран из популярных");
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }

      if (btn.dataset.toggle) {
        const visible = btn.dataset.visible !== "1";
        try {
          await updateProduct(btn.dataset.toggle, { is_visible: visible });
          setNotice("ok", visible ? "Товар показан в каталоге" : "Товар скрыт из каталога");
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }

      if (btn.dataset.main) {
        try {
          await setMainPhoto(btn.dataset.productId, btn.dataset.main);
          setNotice("ok", "Главное фото обновлено");
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }

      if (btn.dataset.move) {
        const p = cardById(btn.dataset.productId);
        if (!p) return;
        const photos = [...(p.product_images || [])];
        const main = photos.filter((x) => x.is_main);
        const rest = photos.filter((x) => !x.is_main);
        const i = rest.findIndex((x) => x.id === btn.dataset.move);
        const j = i + Number(btn.dataset.dir);
        if (i < 0 || j < 0 || j >= rest.length) return;
        [rest[i], rest[j]] = [rest[j], rest[i]];
        const ordered = [...main, ...rest];
        try {
          await reorderPhotos(p.id, ordered.map((x) => x.id));
          p.product_images = ordered;
          rerenderCard(p.id);
          cardStatus(p.id, "Порядок фото сохранён");
        } catch (error) {
          cardStatus(p.id, errorText(error), "error");
        }
        return;
      }
      if (btn.dataset.edit) {
        state.editId = btn.dataset.edit;
        state.dirty = false;
        await refresh();
        window.scrollTo(0, 0);
        return;
      }
      if ("backList" in btn.dataset) {
        if (state.dirty && !confirm("Есть несохранённые изменения. Выйти без сохранения?")) return;
        state.editId = null;
        state.dirty = false;
        await refresh();
        return;
      }
      if (btn.dataset.addPhoto) {
        // Кнопка сама открывает выбор файла: скрытый input не нажимается пальцем на телефоне
        root.querySelector(`[data-photo-for="${btn.dataset.addPhoto}"]`)?.click();
        return;
      }
      if (btn.dataset.deleteProduct) {
        const item = state.cache.products.find((x) => x.id === btn.dataset.deleteProduct);
        if (!confirm(`Удалить «${item ? item.title : "товар"}» навсегда? Фото и совместимость тоже удалятся.`)) return;
        try {
          await deleteProduct(btn.dataset.deleteProduct);
          clearRepositoryCache();
          setNotice("ok", "Товар удалён");
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }
      if (btn.dataset.delete) {
        if (!confirm("Удалить это фото?")) return;
        try {
          await deletePhoto(btn.dataset.delete);
          setNotice("ok", "Фото удалено");
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }
    });

    root.addEventListener("click", async (event) => {
      const botBtn = event.target.closest("[data-bot-setup]");
      if (!botBtn) return;
      botBtn.disabled = true;
      try {
        await setupBot();
        setNotice("ok", "Бот настроен: /start и кнопка меню работают");
      } catch (error) {
        setNotice("error", errorText(error));
      }
      return refresh();
    });

    root.addEventListener("submit", async (event) => {
      const rateForm = event.target.closest("[data-rate]");
      if (rateForm) {
        event.preventDefault();
        const currency = rateForm.dataset.rate;
        const value = Number(rateForm.elements.rate.value);
        try {
          await setRate(currency, value);
          clearRepositoryCache();
          setNotice("ok", `Курс ${currency} сохранён`);
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }
      const brandForm = event.target.closest("[data-new-brand]");
      if (brandForm) {
        event.preventDefault();
        const status = brandForm.querySelector("[data-brand-status]");
        const name = brandForm.elements.name.value.trim();
        if (name.length < 2) return (status.textContent = messages.invalid_name);
        status.textContent = "Добавляем…";
        try {
          await createBrand(name);
          setNotice("ok", `Марка «${name}» добавлена`);
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }

      const modelForm = event.target.closest("[data-new-model]");
      if (modelForm) {
        event.preventDefault();
        const status = modelForm.querySelector("[data-model-status]");
        const brandId = modelForm.elements.brand_id.value;
        const name = modelForm.elements.name.value.trim();
        if (!brandId) return (status.textContent = messages.invalid_brand);
        if (!name) return (status.textContent = messages.invalid_name);
        status.textContent = "Добавляем…";
        try {
          await createModel(brandId, name);
          setNotice("ok", `Модель «${name}» добавлена. Отметьте её у нужных товаров.`);
        } catch (error) {
          setNotice("error", errorText(error));
        }
        return refresh();
      }

      const form = event.target.closest("[data-new-product]");
      if (!form) return;
      event.preventDefault();
      const status = form.querySelector("[data-new-status]");
      const f = form.elements;
      const fields = {
        title: f.title.value.trim(),
        category_id: f.category_id.value,
        price: f.price.value === "" ? NaN : Number(f.price.value),
        stock_status: "in_stock",
        specs: templateSpecs(state.cache?.categories || [], f.category_id.value),
      };
      if (fields.title.length < 3) return (status.textContent = messages.invalid_title);
      if (!fields.category_id) return (status.textContent = messages.invalid_category_id);
      if (!(fields.price >= 0 && fields.price < 1e6)) return (status.textContent = messages.invalid_price);

      status.textContent = "Создаём…";
      try {
        const created = await createProduct(fields);
        rememberCategory(fields.category_id);
        setNotice("ok", "Товар создан. Добавьте фото, если нужно.");
      } catch (error) {
        setNotice("error", errorText(error));
      }
      return refresh();
    });
  },
};
