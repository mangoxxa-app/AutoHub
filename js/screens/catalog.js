// Каталог: категории, марки, кузова BMW, список товаров и карточка с заказом.
// Данные только через repository.js. Выбор хранится в памяти экрана (без смены адреса).

import {
  getCategories,
  getProductsWithSeries,
  getProduct,
  getProductImages,
  productPhotoUrl,
} from "../data/repository.js";
import { escapeHtml } from "../core/dom.js";
import { getWebApp } from "../core/telegram.js";
import { enableImageFallback } from "../core/images.js";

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
};

const leadMessages = {
  invalid_contact: "Укажите телефон или @username (от 3 символов).",
  invalid_options: "Выберите подогрев и цвет рамки.",
  no_init: "Telegram не передал данные входа. Закройте приложение и откройте его снова кнопкой бота.",
  bad_sign: "Сервер не подтвердил вход в Telegram. Сообщите разработчику: код bad_sign.",
  config: "Сервер не настроен: не добавлен токен бота. Сообщите разработчику: код config.",
  save_failed: "Не удалось сохранить заявку. Попробуйте ещё раз позже.",
  network: "Нет связи с сервером. Проверьте интернет и попробуйте снова.",
};

function priceLabel(p) {
  return p.price_type === "fixed"
    ? `${escapeHtml(p.price)} ${escapeHtml(p.currency)}`
    : "По запросу";
}

function stockLabel(p) {
  return p.stock_status === "in_stock" ? "В наличии" : "Под заказ";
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

function productGrid(products) {
  if (!products.length) {
    return `<p class="muted">Товаров по этим фильтрам пока нет. Они появятся после заполнения каталога.</p>`;
  }
  return `
    <div class="grid-products">
      ${products.map((p) => `
        <button class="item-card" data-product="${escapeHtml(p.id)}">
          ${p.image ? `<img class="item-card__art" src="${escapeHtml(productPhotoUrl(p.image))}" alt="" loading="lazy">` : `<span class="item-card__art" aria-hidden="true"></span>`}
          <strong>${escapeHtml(p.title)}</strong>
          <small class="muted">${priceLabel(p)} · ${stockLabel(p)}</small>
        </button>`).join("")}
    </div>`;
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
        <span>Комментарий (необязательно)</span>
        <textarea name="comment" rows="3" maxlength="400"></textarea>
      </label>
      <button class="btn" type="submit">Отправить заявку</button>
      <p class="lead-status" role="status" aria-live="polite"></p>
    </form>`;
}

function productView(product, images, withOptions) {
  const gallery = images.length
    ? images.map((img) => `<img src="${escapeHtml(productPhotoUrl(img.storage_path))}" alt="${escapeHtml(product.title)}" loading="lazy">`).join("")
    : `<div class="item-card__art item-card__art--big" aria-hidden="true"></div>`;
  return `
    <button class="link-back" data-back="1">← Назад к списку</button>
    <h1>${escapeHtml(product.title)}</h1>
    <div class="gallery">${gallery}</div>
    <p class="price-line"><strong>${priceLabel(product)}</strong> <span class="muted">· ${stockLabel(product)}</span></p>
    ${product.description ? `<p>${escapeHtml(product.description)}</p>` : ""}
    <details class="order">
      <summary class="btn order__btn">Заказать</summary>
      ${orderForm({ withOptions })}
    </details>
    <a class="btn btn--ghost manager-link" href="${MANAGER_URL}" target="_blank" rel="noopener">Написать менеджеру</a>`;
}

async function listView(categories) {
  const all = await getProductsWithSeries({ categoryId: state.categoryId });
  let products = all;
  if (state.brand) products = products.filter((p) => p.brands.includes(state.brand));
  if (state.brand === "BMW" && state.series) products = products.filter((p) => p.series.includes(state.series));
  return `
    <h1>Каталог</h1>
    ${categoryChips(categories)}
    ${brandChips(all)}
    ${seriesChips(all)}
    ${productGrid(products)}
    <details class="order order--general">
      <summary class="btn btn--ghost order__btn">Не нашли? Напишите нам</summary>
      <p class="muted">Опишите, что ищете: марка, модель, деталь. Ответим в Telegram.</p>
      <a class="btn btn--ghost manager-link" href="${MANAGER_URL}" target="_blank" rel="noopener">Написать менеджеру</a>
      ${orderForm({ withOptions: false })}
    </details>`;
}

export default {
  theme: "dark",

  async render() {
    if (state.productId) {
      const product = await getProduct(state.productId);
      if (product) {
        state.productTitle = product.title;
        const [images, categories] = await Promise.all([
          getProductImages(product.id),
          getCategories(),
        ]);
        const category = categories.find((c) => c.id === product.category_id);
        return productView(product, images, category?.title === WHEEL_CATEGORY_TITLE);
      }
      state.productId = null;
    }
    const categories = await getCategories();
    return listView(categories);
  },

  async mount(root) {
    // Обработчики вешаем один раз: outlet остаётся тем же элементом между переходами
    if (root.dataset.catalogWired) return;
    root.dataset.catalogWired = "1";
    enableImageFallback(root);

    root.addEventListener("click", (event) => {
      const cat = event.target.closest("[data-cat]");
      const brand = event.target.closest("[data-brand]");
      const series = event.target.closest("[data-series]");
      const prod = event.target.closest("[data-product]");
      const back = event.target.closest("[data-back]");
      if (cat) {
        state.categoryId = cat.dataset.cat || null;
        state.brand = null;
        state.series = null;
        this.refresh(root);
      } else if (brand) {
        state.brand = brand.dataset.brand || null;
        state.series = null;
        this.refresh(root);
      } else if (series) {
        state.series = series.dataset.series || null;
        this.refresh(root);
      } else if (prod) {
        state.productId = prod.dataset.product;
        this.refresh(root);
      } else if (back) {
        state.productId = null;
        this.refresh(root);
      }
    });

    // Заявка: остаёмся на том же экране, без перехода на главную
    root.addEventListener("submit", async (event) => {
      const form = event.target.closest("[data-lead-form]");
      if (!form) return;
      event.preventDefault();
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
      const comment = form.elements.comment.value.trim();
      if (comment) lines.push(comment);

      submit.disabled = true;
      status.textContent = "Отправляем…";
      try {
        const res = await fetch(LEAD_ENDPOINT, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            initData: getWebApp()?.initData || "",
            contact,
            comment: lines.join("\n"),
            product_id: state.productId,
            product_title: state.productId ? state.productTitle : "Общий запрос из каталога",
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          status.textContent = "Заявка отправлена. Менеджер свяжется с вами.";
          form.reset();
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

  async refresh(root) {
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
