// Каталог: категории, марки, кузова BMW, список товаров и карточка с заказом.
// Данные только через repository.js. Выбор хранится в памяти экрана (без смены адреса).

import {
  getCategories,
  getProductsWithSeries,
  getProductFits,
  getProduct,
  getProductImages,
  getSpecDefinitions,
  productPhotoUrl,
} from "../data/repository.js";
import { escapeHtml } from "../core/dom.js";
import { setBackButton } from "../core/telegram.js";

// Назад к списку: нажимаем кнопку «назад» на экране, чтобы сработала та же логика
const backToList = () => document.querySelector("[data-back]")?.click();
import { isFavorite, toggleFavorite } from "../core/favorites-store.js";
import { getMyCar } from "../core/my-car-store.js";
import { setFavoriteRemote } from "../data/me-api.js";
import { getRates } from "../data/repository.js";
import { getCurrency, setCurrency } from "../core/currency-store.js";
import { getWebApp } from "../core/telegram.js";

const LEAD_ENDPOINT = "/api/lead";
const BRAND_ORDER = ["BMW", "Audi", "Mercedes-Benz"];
const SERIES_ORDER = ["E", "F", "G", "U", "Другие"];
// Для рулей спрашиваем подогрев и цвет рамки
const WHEEL_CATEGORY_TITLE = "Рули";
const MANAGER_URL = "https://t.me/AutoHub_MANAGER";

const state = {
  categoryId: null,
  brand: null,
  series: null,
  productId: null,
  productTitle: null,
  query: "",
  sort: "new",
  inStock: false,
  myCarOnly: false,
};
// Список товаров текущей категории: фильтры по поиску и сортировке применяются без запроса к базе
let listCache = [];

const leadMessages = {
  invalid_car: "Укажите марку и модель авто и год выпуска (4 цифры).",
  invalid_contact: "Укажите телефон или @username (от 3 символов).",
  invalid_options: "Выберите подогрев и цвет рамки.",
  no_init: "Telegram не передал данные входа. Закройте приложение и откройте его снова кнопкой бота.",
  bad_sign: "Сервер не подтвердил вход в Telegram. Сообщите разработчику: код bad_sign.",
  config: "Сервер не настроен: не добавлен токен бота. Сообщите разработчику: код config.",
  save_failed: "Не удалось сохранить заявку. Попробуйте ещё раз позже.",
  network: "Нет связи с сервером. Проверьте интернет и попробуйте снова.",
};

// Блок «О покупке»: только подтверждённые факты (порядок заказа и гарантия — из раздела «Инструкция»).
// Доставку, самовывоз и возврат добавим после подтверждения условий владельцем: delivery / returns.
const TRUST = {
  steps: ["Оставьте заявку на товар", "Менеджер уточнит наличие и детали", "Заказ согласован после подтверждения менеджером"],
  rows: [{ title: "Гарантия", text: "3 месяца на товар" }],
  delivery: null,
  returns: null,
};

function trustBlock() {
  const rows = [...TRUST.rows, TRUST.delivery && { title: "Получение", text: TRUST.delivery }, TRUST.returns && { title: "Возврат", text: TRUST.returns }].filter(Boolean);
  return `
    <section class="trust" aria-label="О покупке">
      <h3 class="trust__title">О покупке</h3>
      <ol class="trust__steps">${TRUST.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ol>
      ${rows.map((r) => `<p class="trust__row"><strong>${escapeHtml(r.title)}</strong><span>${escapeHtml(r.text)}</span></p>`).join("")}
    </section>`;
}

// Готовый вопрос менеджеру: название, артикул, цена и авто клиента — печатать не нужно
function askText(product) {
  const car = getMyCar();
  const lines = ["Здравствуйте! Вопрос по товару:", product.title];
  if (product.sku) lines.push(`Артикул: ${product.sku}`);
  lines.push(`Цена: ${priceLabel(product)}`);
  if (car) lines.push(`Авто: ${[car.brandName, car.family, car.body ? `(${car.body})` : ""].filter(Boolean).join(" ")}`);
  return lines.join("\n");
}

// Статусы, при которых клиент может оставить запрос «сообщить, когда появится»
const WAITABLE = ["soon", "out_of_stock"];

function notifyForm() {
  const username = getWebApp()?.initDataUnsafe?.user?.username;
  return `
    <form class="lead-form" data-lead-form data-kind="notify" novalidate>
      <label class="field">
        <span>Телефон или @username</span>
        <input name="contact" type="text" autocomplete="off" maxlength="100" value="${username ? escapeHtml(`@${username}`) : ""}" required>
      </label>
      <p class="order__hint">Запрос получит менеджер. Когда товар появится, мы сообщим вам в Telegram.</p>
      <button class="btn" type="submit">Сообщить мне</button>
      <p class="lead-status" role="status" aria-live="polite"></p>
    </form>`;
}

// Текущая валюта и курсы (BYN = 1). Заполняются в renderContent.
let money = { currency: "BYN", rates: { BYN: 1 } };

function toByn(price, fromCurrency = "BYN") {
  return Number(price) * (fromCurrency === "BYN" ? 1 : money.rates[fromCurrency] || 1);
}

function priceLabel(p) {
  if (p.price_type !== "fixed") return "По запросу";
  const rate = money.rates[money.currency] || 1;
  const value = money.currency === "BYN" ? toByn(p.price, p.currency) : toByn(p.price, p.currency) / rate;
  const digits = money.currency === "RUB" ? 0 : 2;
  return `${value.toLocaleString("ru-RU", { maximumFractionDigits: digits })} ${money.currency}`;
}

// Статус наличия: одинаковая форма для карточки и страницы товара
// Статусы наличия: подпись и цвет плашки
const STOCK = {
  in_stock: { label: "В наличии", cls: "status--ok" },
  soon: { label: "Скоро в наличии", cls: "status--soon" },
  on_order: { label: "Под заказ", cls: "status--order" },
  out_of_stock: { label: "Не в наличии", cls: "status--out" },
};
const stockOf = (p) => STOCK[p.stock_status] || STOCK.on_order;

function stockBadge(p) {
  const st = stockOf(p);
  return `<span class="status ${st.cls}"><i class="status__dot" aria-hidden="true"></i>${st.label}</span>`;
}

function chip(active, attrs, label) {
  return `<button class="chip ${active ? "chip--active" : ""}" ${attrs}>${escapeHtml(label)}</button>`;
}

function categoryChips(categories) {
  return `
    <div class="chips" role="tablist">
      ${chip(state.categoryId === null, 'data-cat=""', "Все")}
      ${categories.map((c) => chip(state.categoryId === c.id, `data-cat="${escapeHtml(c.id)}"`, c.title)).join("")}
    </div>`;
}

function brandChips(products) {
  const found = new Set(products.flatMap((p) => p.brands));
  const list = [
    ...BRAND_ORDER.filter((b) => found.has(b)),
    ...[...found].filter((b) => !BRAND_ORDER.includes(b)).sort(),
  ];
  if (!list.length) return "";
  return `
    <div class="chips chips--sub" role="tablist">
      ${chip(state.brand === null, 'data-brand=""', "Все марки")}
      ${list.map((b) => chip(state.brand === b, `data-brand="${escapeHtml(b)}"`, b)).join("")}
    </div>`;
}

// Кузова показываем только для BMW
function seriesChips(products) {
  if (state.brand !== "BMW") return "";
  const found = new Set(products.flatMap((p) => p.series));
  const list = SERIES_ORDER.filter((s) => found.has(s));
  if (!list.length) return "";
  return `
    <div class="chips chips--sub" role="tablist">
      ${chip(state.series === null, 'data-series=""', "Все кузова")}
      ${list.map((s) => chip(state.series === s, `data-series="${escapeHtml(s)}"`, s)).join("")}
    </div>`;
}

function statusTag(p) {
  const st = stockOf(p);
  return `<span class="p-card__tag status ${st.cls}${p.stock_status === "in_stock" ? " p-card__tag--ok" : ""}"><i class="status__dot" aria-hidden="true"></i>${st.label}</span>`;
}

// Совпадение с выбранным авто: только по данным товара (совместимость), без догадок
function carMatch(p, car) {
  return Boolean(car && p.fits?.some((f) => f.family === car.family && (!car.body || f.body === car.body)));
}
const FIT_BADGE = `<span class="fit-badge">Подходит для вашего авто</span>`;

export function productCard(p, { car = null } = {}) {
  const photo = p.image
    ? `<img class="p-card__photo" src="${escapeHtml(productPhotoUrl(p.image))}" alt="" loading="lazy" decoding="async">`
    : `<span class="p-card__photo p-card__photo--empty" aria-hidden="true"></span>`;
  const brand = `<small class="p-card__brand">${p.brands?.length ? escapeHtml(p.brands.join(" · ")) : "&nbsp;"}</small>`;
  const metaText = p.series?.length ? `Кузов: ${p.series.join(", ")}` : p.models?.length ? `Модели: ${p.models.join(", ")}` : "";
  const meta = `<small class="p-card__meta">${metaText ? escapeHtml(metaText) : "&nbsp;"}</small>`;
  return `
    <article class="p-card">
      <button class="p-card__open" data-product="${escapeHtml(p.id)}" aria-label="${escapeHtml(p.title)}">
        ${photo}
        ${statusTag(p)}
        <span class="p-card__body">
          ${brand}
          ${carMatch(p, car) ? FIT_BADGE : ""}
          <strong class="p-card__title">${escapeHtml(p.title)}</strong>
          <span class="p-card__price">${priceLabel(p)}</span>
          ${meta}
        </span>
      </button>
      <button class="p-card__fav" data-fav="${escapeHtml(p.id)}" aria-pressed="${isFavorite(p.id)}" aria-label="В избранное">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/></svg>
      </button>
    </article>`;
}

function productGrid(products) {
  if (!products.length) {
    return `
      <div class="empty-results">
        <h2>Ничего не найдено</h2>
        <p class="muted">Попробуйте изменить фильтры или поиск. Если нужной детали нет, напишите нам, подскажем.</p>
        ${hasActiveFilters() ? `<button class="btn btn--ghost btn--small" type="button" data-reset="1">Сбросить фильтры</button>` : ""}
        <a class="btn btn--small" href="${MANAGER_URL}" target="_blank" rel="noopener">Написать менеджеру</a>
      </div>`;
  }
  const car = getMyCar();
  return `<div class="grid-products">${products.map((p) => productCard(p, { car })).join("")}</div>`;
}

function radioGroup(name, legend, values) {
  return `
    <fieldset class="opt-group">
      <legend>${escapeHtml(legend)}</legend>
      <div class="opt-row">
        ${values.map((v) => `
          <label class="opt">
            <input type="radio" name="${name}" value="${escapeHtml(v)}">
            <span>${escapeHtml(v)}</span>
          </label>`).join("")}
      </div>
    </fieldset>`;
}

// Форма заявки. withOptions — для рулей: подогрев и цвет рамки (значения попадают в комментарий).
function orderForm({ withOptions }) {
  const options = withOptions
    ? radioGroup("heated", "Подогрев", ["Есть", "Нет"]) + radioGroup("frame", "Цвет рамки", ["Чёрная", "Серебристая"])
    : "";
  return `
    <form class="lead-form" data-lead-form novalidate>
      ${options}
      <label class="field">
        <span>Телефон или @username</span>
        <input name="contact" type="text" autocomplete="off" maxlength="100" required>
      </label>
      <label class="field">
        <span>Марка и модель вашего авто</span>
        <input name="car" type="text" maxlength="100" placeholder="например, BMW 5 серия" required>
      </label>
      <label class="field">
        <span>Год выпуска</span>
        <input name="year" type="text" inputmode="numeric" maxlength="4" placeholder="например, 2015" required>
      </label>
      <p class="order__hint">Без марки, модели и года мы не сможем подобрать руль.</p>
      <button class="btn" type="submit">Отправить заявку</button>
      <p class="lead-status" role="status" aria-live="polite"></p>
    </form>`;
}

function gallery(product, images) {
  if (!images.length) {
    return `<div class="pgal"><div class="pgal__track"><span class="pgal__slide pgal__slide--empty" aria-hidden="true"></span></div></div>`;
  }
  const slides = images.map((img) => `<div class="pgal__slide"><img src="${escapeHtml(productPhotoUrl(img.storage_path))}" alt="${escapeHtml(product.title)}" loading="lazy"></div>`).join("");
  // Счётчик и точки — только если фото больше одного
  const nav = images.length > 1
    ? `<span class="pgal__count">1 / ${images.length}</span>
       <div class="pgal__dots">${images.map((_, i) => `<span class="${i === 0 ? "is-on" : ""}"></span>`).join("")}</div>`
    : "";
  return `<div class="pgal"><div class="pgal__track" data-gal>${slides}</div>${nav}</div>`;
}

// Блок совместимости: показываем только если данные есть

// Характеристики товара: показываем только заполненные (да/нет — подпись «С…» / «Без…»; текст — «Название: значение»)
function specsBlock(specs, defs) {
  if (!specs || !defs?.length) return "";
  const items = defs.map((d) => {
    const v = specs[d.key];
    if (v === undefined || v === null || v === "") return "";
    const text = d.kind === "bool" ? (v === true ? d.true_label : d.false_label) : `${d.label}: ${v}`;
    return text ? `<li>${escapeHtml(text)}</li>` : "";
  }).join("");
  return items ? `<h3 class="pspec__title">Характеристики</h3><ul class="pfeat">${items}</ul>` : "";
}

// Срок в неделях с правильным склонением: «1 неделя», «3 недели», «5 недель»
function weeksText(n) {
  const d10 = n % 10;
  const d100 = n % 100;
  const word = d10 === 1 && d100 !== 11 ? "неделя" : d10 >= 2 && d10 <= 4 && (d100 < 12 || d100 > 14) ? "недели" : "недель";
  return `${n} ${word}`;
}

function productView(product, images, withOptions, fitment = [], specDefs = []) {
  const fav = isFavorite(product.id);
  return `
    <button class="link-back" data-back="1">← Назад к списку</button>
    <div class="pgal-wrap">${gallery(product, images)}${carMatch(product, getMyCar()) ? FIT_BADGE : ""}</div>
    <div class="pinfo">
      <div class="pinfo__head">
        <h1>${escapeHtml(product.title)}</h1>
        <button class="p-card__fav p-card__fav--big" data-fav="${escapeHtml(product.id)}" aria-pressed="${fav}" aria-label="В избранное">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/></svg>
        </button>
      </div>
      <p class="price-line"><strong>${priceLabel(product)}</strong> ${stockBadge(product)}</p>
      ${product.stock_status === "on_order" && product.lead_time_weeks ? `<p class="lead-time">Ориентировочно ${weeksText(product.lead_time_weeks)}</p>` : ""}
      ${specsBlock(product.specs, specDefs)}
      ${product.specs?.heating === true ? `<p class="fit-note">Возможность установки зависит от комплектации автомобиля.</p>` : ""}
    </div>
    <details class="order">
      <summary class="btn order__btn"><span>Заказать</span><span class="order__price">${priceLabel(product)}</span></summary>
      ${orderForm({ withOptions })}
    </details>
    ${WAITABLE.includes(product.stock_status) ? `
    <details class="order order--notify">
      <summary class="btn btn--ghost order__btn"><span>Сообщить, когда появится</span></summary>
      ${notifyForm()}
    </details>` : ""}
    <a class="btn btn--ghost manager-link" data-ask="${escapeHtml(askText(product))}" href="${MANAGER_URL}?text=${encodeURIComponent(askText(product))}" target="_blank" rel="noopener">Спросить о товаре</a>
    <p class="ask-hint" hidden>Текст вопроса скопирован. Если он не появился в чате, просто вставьте его.</p>
    ${trustBlock()}`;
}

const SORTS = [
  { value: "new", label: "Сначала новые" },
  { value: "price-asc", label: "Дешевле" },
  { value: "price-desc", label: "Дороже" },
];

function hasActiveFilters() {
  return Boolean(state.query.trim() || state.inStock || state.myCarOnly || state.sort !== "new" || state.brand || state.series);
}

function applyFilters(all) {
  let list = all;
  if (state.brand) list = list.filter((p) => p.brands.includes(state.brand));
  if (state.brand === "BMW" && state.series) list = list.filter((p) => p.series.includes(state.series));
  const q = state.query.trim().toLowerCase();
  if (q) list = list.filter((p) => p.title.toLowerCase().includes(q));
  if (state.inStock) list = list.filter((p) => p.stock_status === "in_stock");
  const car = getMyCar();
  if (state.myCarOnly && car) {
    list = list.filter((p) => carMatch(p, car));
  }
  if (state.sort === "price-asc" || state.sort === "price-desc") {
    // Товары «По запросу» без цены уходят в конец
    const dir = state.sort === "price-asc" ? 1 : -1;
    list = [...list].sort((a, b) => {
      const pa = a.price_type === "fixed" ? Number(a.price) : null;
      const pb = b.price_type === "fixed" ? Number(b.price) : null;
      if (pa === null && pb === null) return 0;
      if (pa === null) return 1;
      if (pb === null) return -1;
      return (pa - pb) * dir;
    });
  }
  return list;
}

function currencySwitch() {
  const codes = Object.keys(money.rates);
  if (codes.length < 2) return "";
  return `<div class="toolbar__row toolbar__price currency-switch"><span class="muted">Валюта</span>${codes.map((c) =>
    `<button class="chip ${c === money.currency ? "chip--active" : ""}" data-currency="${c}" aria-pressed="${c === money.currency}">${c}</button>`).join("")}</div>`;
}

// Сколько фильтров выбрано (для счётчика у кнопки «Фильтры»)
function activeFilterCount() {
  return [state.categoryId, state.brand, state.series].filter(Boolean).length
    + (state.inStock ? 1 : 0) + (state.myCarOnly && getMyCar() ? 1 : 0);
}

// Категории, марки, серии, наличие, валюта — в одном свёрнутом блоке
function filtersBlock(categories, all) {
  const count = activeFilterCount();
  return `
    <details class="filters" ${count ? "open" : ""}>
      <summary class="filters__summary">Фильтры${count ? `<span class="filters__count">${count}</span>` : ""}</summary>
      <div class="filters__body">
        ${categoryChips(categories)}
        ${brandChips(all)}
        ${seriesChips(all)}
        <div class="toolbar__row">
          ${getMyCar() ? `<button class="chip ${state.myCarOnly ? "chip--active" : ""}" data-mycar aria-pressed="${state.myCarOnly}">Мой авто</button>` : ""}
          <button class="chip ${state.inStock ? "chip--active" : ""}" data-instock aria-pressed="${state.inStock}">В наличии</button>
        </div>
        ${currencySwitch()}
      </div>
    </details>`;
}

function toolbar() {
  return `
    <div class="toolbar">
      <input class="search" type="search" data-search placeholder="Поиск по названию" value="${escapeHtml(state.query)}" autocomplete="off" enterkeyhint="search">
      <div class="toolbar__row">
        <select class="sort" data-sort aria-label="Сортировка">
          ${SORTS.map((o) => `<option value="${o.value}" ${state.sort === o.value ? "selected" : ""}>${o.label}</option>`).join("")}
        </select>
        ${hasActiveFilters() ? `<button class="link-back toolbar__reset" data-reset="1">Сбросить</button>` : ""}
      </div>
      <div class="active-chips" data-chips>${activeChipsHtml()}</div>
    </div>`;
}

// Активные фильтры: каждый можно снять крестиком
function activeChipsHtml() {
  const chips = [];
  if (state.query.trim()) chips.push(["query", `Поиск: ${state.query.trim()}`]);
  if (state.myCarOnly && getMyCar()) chips.push(["mycar", "Мой авто"]);
  if (state.inStock) chips.push(["instock", "В наличии"]);
  return chips.map(([key, label]) => `<button class="chip chip--active chip--removable" data-remove="${key}" aria-label="Убрать фильтр: ${escapeHtml(label)}">${escapeHtml(label)} ✕</button>`).join("");
}

async function listView(categories) {
  const all = await getProductsWithSeries({ categoryId: state.categoryId });
  listCache = all;
  return `
    <h1>Каталог</h1>
    ${filtersBlock(categories, all)}
    ${toolbar()}
    <div class="list-results">${productGrid(applyFilters(all))}</div>
    <details class="order order--general">
      <summary class="help-link">Не нашли? Напишите нам</summary>
      <p class="muted">Опишите, что ищете: марка, модель, деталь. Ответим в Telegram.</p>
      <a class="btn btn--ghost manager-link" href="${MANAGER_URL}" target="_blank" rel="noopener">Написать менеджеру</a>
      ${orderForm({ withOptions: false })}
    </details>`;
}

// Обновляем только результаты и кнопку «Сбросить», поле поиска не трогаем (фокус сохраняется)
function updateResults(root) {
  const box = root.querySelector(".list-results");
  if (box) {
    box.dataset.fast = "1";
    box.innerHTML = productGrid(applyFilters(listCache));
  }
  const chips = root.querySelector("[data-chips]");
  if (chips) chips.innerHTML = activeChipsHtml();
  const row = root.querySelector(".toolbar__row");
  if (row) {
    const reset = row.querySelector("[data-reset]");
    if (hasActiveFilters() && !reset) row.insertAdjacentHTML("beforeend", `<button class="link-back toolbar__reset" data-reset="1">Сбросить</button>`);
    if (!hasActiveFilters() && reset) reset.remove();
  }
}

// Содержимое экрана каталога (список или карточка товара)
// Курсы и выбранная валюта: если курс не задан, остаёмся на BYN. Вызывают все экраны с ценами.
export async function loadMoney() {
  const rates = await getRates().catch(() => ({ BYN: 1 }));
  const chosen = getCurrency();
  money = { currency: rates[chosen] ? chosen : "BYN", rates };
  return money;
}

async function renderContent() {
    await loadMoney();

    if (state.productId) {
      const product = await getProduct(state.productId);
      if (product) {
        state.productTitle = product.title;
        const [images, categories, specDefs, fits] = await Promise.all([
          getProductImages(product.id),
          getCategories(),
          getSpecDefinitions(product.category_id),
          getProductFits(product.id),
        ]);
        product.fits = fits;
        const category = categories.find((c) => c.id === product.category_id);
        // Подогрев и цвет рамки теперь указаны в самом товаре (отдельными позициями), поэтому в заявке их не спрашиваем
        setBackButton(backToList);
        return productView(product, images, false, [], specDefs);
      }
      state.productId = null;
    }
    setBackButton(null);
    const categories = await getCategories();
    return listView(categories);
}

// Скелетон первой загрузки: вместо пустого экрана показываем форму будущей сетки
function skeletonHtml() {
  const card = `<div class="p-card sk-card"><div class="sk sk--photo"></div><div class="sk-body"><span class="sk sk--line sk--short"></span><span class="sk sk--line"></span><span class="sk sk--line sk--price"></span></div></div>`;
  return `<div class="catalog-screen" data-skeleton="1"><div class="sk-toolbar"><span class="sk sk--chip"></span><span class="sk sk--chip"></span><span class="sk sk--chip"></span></div><div class="grid-products">${card.repeat(6)}</div></div>`;
}

// Полноэкранный просмотр фото товара: листание пальцем, счётчик, закрытие (кнопка, Esc)
// Плавная подмена экрана: кроссфейд, а у фото товара — «перелёт» с карточки на страницу и обратно.
// Работает там, где есть View Transitions (новые iOS/Android WebView); иначе — мгновенная подмена, как раньше.
function swapScreen(apply, { from = null, to = null } = {}) {
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!document.startViewTransition || reduce) {
    apply();
    return;
  }
  const de = document.documentElement;
  const names = new Set();
  const name = (el) => {
    if (el) {
      el.style.viewTransitionName = "ppic";
      names.add(el);
    }
  };
  name(from);
  de.classList.add("vt");
  const t = document.startViewTransition(() => {
    apply();
    name(typeof to === "function" ? to() : to);
  });
  t.finished.catch(() => {}).finally(() => {
    de.classList.remove("vt");
    names.forEach((el) => { el.style.viewTransitionName = ""; });
  });
}

function openViewer(urls, start) {
  document.querySelector(".pview")?.remove();
  const el = document.createElement("div");
  el.className = "pview";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.innerHTML = `
    <div class="pview__top"><span class="pview__count"></span><button type="button" class="pview__close" aria-label="Закрыть">✕</button></div>
    <div class="pview__track">${urls.map((u) => `<div class="pview__slide"><img src="${escapeHtml(u)}" alt="" decoding="async"></div>`).join("")}</div>`;
  const track = el.querySelector(".pview__track");
  const count = el.querySelector(".pview__count");
  const update = () => {
    const i = Math.round(track.scrollLeft / Math.max(track.clientWidth, 1));
    count.textContent = `${Math.min(i + 1, urls.length)} / ${urls.length}`;
  };
  const close = () => {
    el.remove();
    document.removeEventListener("keydown", onKey);
    document.body.style.overflow = "";
  };
  const onKey = (event) => {
    if (event.key === "Escape") close();
  };
  track.addEventListener("scroll", update, { passive: true });
  el.querySelector(".pview__close").addEventListener("click", close);
  // Потянуть фото вниз — закрыть: двигаем только transform и прозрачность
  let drag = null;
  el.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".pview__close")) return;
    drag = { x: e.clientX, y: e.clientY, axis: null, dy: 0 };
  });
  el.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.axis && Math.hypot(dx, dy) > 8) drag.axis = Math.abs(dy) > Math.abs(dx) * 1.2 ? "y" : "x";
    if (drag.axis !== "y") return;
    drag.dy = Math.max(dy, 0);
    track.style.transition = "none";
    track.style.transform = `translateY(${drag.dy}px)`;
    el.style.backgroundColor = `rgba(0, 0, 0, ${Math.max(1 - drag.dy / 400, 0.3)})`;
  });
  const endDrag = () => {
    if (!drag) return;
    const { axis, dy } = drag;
    drag = null;
    if (axis !== "y") return;
    if (dy > 110) {
      track.style.transition = "transform 0.18s ease-out, opacity 0.18s ease-out";
      track.style.transform = "translateY(60vh)";
      track.style.opacity = "0";
      el.style.transition = "background-color 0.18s ease-out";
      el.style.backgroundColor = "rgba(0, 0, 0, 0)";
      setTimeout(close, 180);
    } else {
      track.style.transition = "transform 0.22s var(--ease, ease-out)";
      track.style.transform = "";
      el.style.backgroundColor = "";
    }
  };
  el.addEventListener("pointerup", endDrag);
  el.addEventListener("pointercancel", endDrag);
  document.addEventListener("keydown", onKey);
  document.body.append(el);
  document.body.style.overflow = "hidden";
  requestAnimationFrame(() => {
    track.scrollLeft = start * track.clientWidth;
    update();
  });
}

// Открыть карточку товара из другого экрана (избранное)
export function openProduct(id) {
  state.productId = id;
  state.productTitle = null;
}

export default {
  theme: "dark",

  // Переход по ссылке #catalog/<id>
  openFromLink(id) {
    openProduct(id);
  },

  async render() {
    // Первый показ: скелетон, данные подставятся в mount; дальше — сразу из кэша
    if (!state.ready) return skeletonHtml();
    return `<div class="catalog-screen">${await renderContent()}</div>`;
  },

  async mount(root) {
    // Обработчики вешаем один раз: outlet общий для всех экранов, поэтому проверяем, что событие из каталога
    if (root.dataset.catalogWired) return;
    root.dataset.catalogWired = "1";
    const inCatalog = (event) => Boolean(event.target.closest?.(".catalog-screen"));

    // Счётчик и точки галереи обновляем по прокрутке (scroll не всплывает, нужна фаза capture)
    root.addEventListener("scroll", (event) => {
      if (!inCatalog(event)) return;
      const track = event.target.closest?.("[data-gal]");
      if (!track) return;
      const slide = Math.round(track.scrollLeft / track.clientWidth);
      const wrap = track.parentElement;
      const count = wrap.querySelector(".pgal__count");
      if (count) count.textContent = `${slide + 1} / ${track.children.length}`;
      wrap.querySelectorAll(".pgal__dots span").forEach((d, i) => d.classList.toggle("is-on", i === slide));
    }, true);

    // Тап по фото товара — полноэкранный просмотр с того же места галереи
    root.addEventListener("click", (event) => {
      if (!inCatalog(event)) return;
      const img = event.target.closest?.(".pgal__slide img");
      const track = img?.closest("[data-gal]");
      if (!img || !track) return;
      const urls = [...track.querySelectorAll("img")].map((i) => i.src);
      openViewer(urls, [...track.children].indexOf(img.parentElement));
    });

    // Высота верхней панели нужна, чтобы строка «Назад к списку» не пряталась под ней
    const topbar = document.querySelector(".topbar");
    if (topbar) document.documentElement.style.setProperty("--topbar-h", `${topbar.offsetHeight}px`);

    // «Спросить о товаре»: ссылка сама подставляет текст; копия в буфер — запасной путь, если Telegram его не подставит
    root.addEventListener("click", (event) => {
      if (!inCatalog(event)) return;
      const ask = event.target.closest?.("[data-ask]");
      if (!ask) return;
      const hint = root.querySelector(".ask-hint");
      Promise.resolve(navigator.clipboard?.writeText(ask.dataset.ask)).then(
        () => { if (hint) hint.hidden = false; },
        () => {}
      );
    });

    // Первый показ: подменяем скелетон реальным содержимым (если экран ещё на месте)
    if (root.querySelector("[data-skeleton]")) {
      const html = await renderContent();
      state.ready = true;
      if (root.querySelector("[data-skeleton]")) {
        root.innerHTML = `<div class="catalog-screen fade-in">${html}</div>`;
      }
    }

    root.addEventListener("input", (event) => {
      if (inCatalog(event) && event.target.matches?.("[data-search]")) {
        state.query = event.target.value;
        updateResults(root);
      }
    });
    root.addEventListener("change", (event) => {
      if (inCatalog(event) && event.target.matches?.("[data-sort]")) {
        state.sort = event.target.value;
        updateResults(root);
      }
    });

    root.addEventListener("click", (event) => {
      if (!inCatalog(event)) return;
      const removable = event.target.closest("[data-remove]");
      if (removable) {
        const key = removable.dataset.remove;
        if (key === "query") state.query = "";
        if (key === "mycar") state.myCarOnly = false;
        if (key === "instock") state.inStock = false;
        this.refresh(root, { morph: true });
        return;
      }
      if (event.target.closest("[data-mycar]")) {
        state.myCarOnly = !state.myCarOnly;
        const btn = event.target.closest("[data-mycar]");
        btn.classList.toggle("chip--active", state.myCarOnly);
        btn.setAttribute("aria-pressed", String(state.myCarOnly));
        updateResults(root);
        return;
      }
      if (event.target.closest("[data-instock]")) {
        state.inStock = !state.inStock;
        const btn = event.target.closest("[data-instock]");
        btn.classList.toggle("chip--active", state.inStock);
        btn.setAttribute("aria-pressed", String(state.inStock));
        updateResults(root);
        return;
      }
      if (event.target.closest("[data-reset]")) {
        state.query = "";
        state.sort = "new";
        state.inStock = false;
        state.myCarOnly = false;
        state.brand = null;
        state.series = null;
        this.refresh(root, { morph: true });
        return;
      }
      const curBtn = event.target.closest("[data-currency]");
      if (curBtn) {
        setCurrency(curBtn.dataset.currency);
        this.refresh(root, { morph: true });
        return;
      }
      const cat = event.target.closest("[data-cat]");
      const brand = event.target.closest("[data-brand]");
      const series = event.target.closest("[data-series]");
      const prod = event.target.closest("[data-product]");
      const fav = event.target.closest("[data-fav]");
      if (fav) {
        // Сердечко меняет только себя, список не перерисовываем
        const on = toggleFavorite(fav.dataset.fav);
        fav.setAttribute("aria-pressed", String(on));
        // Короткий «пульс» сердечка при добавлении (CSS учитывает системное «уменьшить движение»)
        fav.classList.remove("is-pop");
        void fav.offsetWidth;
        fav.classList.add("is-pop");
        setFavoriteRemote(fav.dataset.fav, on); // сервер — если вход через Telegram; ошибка не мешает
        return;
      }
      const back = event.target.closest("[data-back]");
      if (cat) {
        state.categoryId = cat.dataset.cat || null;
        state.brand = null;
        state.series = null;
        this.refresh(root, { morph: true });
      } else if (brand) {
        state.brand = brand.dataset.brand || null;
        state.series = null;
        this.refresh(root, { morph: true });
      } else if (series) {
        state.series = series.dataset.series || null;
        this.refresh(root, { morph: true });
      } else if (prod) {
        state.productId = prod.dataset.product;
        this.refresh(root, { morph: true, from: prod.querySelector(".p-card__photo"), to: () => root.querySelector(".pgal__slide img") });
      } else if (back) {
        const leftId = state.productId;
        const leftImg = root.querySelector(".pgal__slide img");
        state.productId = null;
        setBackButton(null);
        this.refresh(root, { morph: true, from: leftImg, to: () => root.querySelector(`[data-product="${CSS.escape(leftId)}"] .p-card__photo`) });
      }
    });

    // Заявка: остаёмся на том же экране, без перехода на главную
    root.addEventListener("submit", async (event) => {
      const form = event.target.closest("[data-lead-form]");
      if (!form) return;
      event.preventDefault();
      const isNotify = form.dataset.kind === "notify";
      const status = form.querySelector(".lead-status");
      const submit = form.querySelector("button[type=submit]");
      const contact = form.elements.contact.value.trim();
      if (contact.length < 3) {
        status.textContent = leadMessages.invalid_contact;
        return;
      }

      // Опции рулей (если есть на форме)
      const lines = [];
      if (form.elements.heated) {
        const heated = form.elements.heated.value;
        const frame = form.elements.frame.value;
        if (!heated || !frame) {
          status.textContent = leadMessages.invalid_options;
          return;
        }
        lines.push(`Подогрев: ${heated}`, `Цвет рамки: ${frame}`);
      }
      const car = form.elements.car?.value.trim() || "";
      const year = form.elements.year?.value.trim() || "";
      if (form.elements.car) {
        if (car.length < 2 || !/^(19|20)\d{2}$/.test(year)) {
          status.textContent = leadMessages.invalid_car;
          return;
        }
        lines.push(`Авто: ${car}, ${year} г.`);
      }

      submit.disabled = true;
      status.textContent = "Отправляем…";
      try {
        const res = await fetch(LEAD_ENDPOINT, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            initData: getWebApp()?.initData || "",
            kind: isNotify ? "notify" : "order",
            contact,
            comment: lines.join("\n"),
            product_id: state.productId,
            product_title: state.productId ? state.productTitle : "Общий запрос из каталога",
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          // Подтверждение вместо формы: что ушло и что будет дальше
          const what = state.productId ? state.productTitle : "общий запрос";
          if (isNotify) {
            form.insertAdjacentHTML("afterend", `
            <div class="lead-done" role="status">
              <span class="lead-done__ok" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
              <strong>${data.existing ? "Запрос уже принят" : "Запрос принят"}</strong>
              <p class="muted">Когда «${escapeHtml(what)}» появится в наличии, мы сообщим вам.</p>
              <p class="muted small">Запрос передан менеджеру.</p>
            </div>`);
            form.remove();
            return;
          }
          form.insertAdjacentHTML("afterend", `
            <div class="lead-done" role="status">
              <span class="lead-done__ok" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
              <strong>Заявка отправлена</strong>
              <p class="muted">${escapeHtml(what)}. Менеджер свяжется с вами в Telegram, чтобы уточнить наличие и детали.</p>
              <p class="muted small">Заказ считается согласованным только после подтверждения менеджером.</p>
              <button class="btn btn--ghost" type="button" data-back="1">Вернуться к списку</button>
            </div>`);
          form.remove();
        } else {
          status.textContent = leadMessages[data.error] || leadMessages.save_failed;
        }
      } catch {
        status.textContent = leadMessages.network;
      } finally {
        submit.disabled = false;
      }
    });
  },

  async refresh(root, opts = {}) {
    if (opts.morph) {
      let html;
      try {
        html = await this.render();
      } catch (error) {
        console.error(error);
        html = '<p class="muted">Не удалось загрузить каталог. Попробуйте обновить.</p>';
      }
      swapScreen(() => { root.innerHTML = html; window.scrollTo(0, 0); }, { from: opts.from, to: opts.to });
      return;
    }
    root.innerHTML = '<p class="muted">Загрузка…</p>';
    try {
      root.innerHTML = await this.render();
    } catch (error) {
      console.error(error);
      root.innerHTML = '<p class="muted">Не удалось загрузить каталог. Попробуйте обновить.</p>';
    }
    window.scrollTo(0, 0);
  },
};
