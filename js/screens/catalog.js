// Каталог: категории, список товаров и карточка товара. Данные только через repository.js.
// Выбор категории и товара хранится в памяти экрана (без смены адреса), чтобы не менять роутер.

import {
  getCategories,
  getProductsWithSeries,
  getProduct,
  getProductImages,
  productPhotoUrl,
} from "../data/repository.js";
import { escapeHtml } from "../core/dom.js";

const state = { categoryId: null, productId: null, series: null };

function priceLabel(p) {
  return p.price_type === "fixed"
    ? `${escapeHtml(p.price)} ${escapeHtml(p.currency)}`
    : "По запросу";
}

function stockLabel(p) {
  return p.stock_status === "in_stock" ? "В наличии" : "Под заказ";
}

function chips(categories) {
  return `
    <div class="chips" role="tablist">
      <button class="chip ${state.categoryId === null ? "chip--active" : ""}" data-cat="">Все</button>
      ${categories.map((c) => `
        <button class="chip ${state.categoryId === c.id ? "chip--active" : ""}" data-cat="${escapeHtml(c.id)}">${escapeHtml(c.title)}</button>`).join("")}
    </div>`;
}

function productGrid(products) {
  if (!products.length) {
    return `<p class="muted">В этой категории товаров пока нет. Они появятся после заполнения каталога.</p>`;
  }
  return `
    <div class="grid-products">
      ${products.map((p) => `
        <button class="item-card" data-product="${escapeHtml(p.id)}">
          <span class="item-card__art" aria-hidden="true"></span>
          <strong>${escapeHtml(p.title)}</strong>
          <small class="muted">${priceLabel(p)} · ${stockLabel(p)}</small>
        </button>`).join("")}
    </div>`;
}

function productView(product, images) {
  const gallery = images.length
    ? images.map((img) => `<img src="${escapeHtml(productPhotoUrl(img.storage_path))}" alt="${escapeHtml(product.title)}" loading="lazy">`).join("")
    : `<div class="item-card__art item-card__art--big" aria-hidden="true"></div>`;
  return `
    <button class="link-back" data-back="1">← Назад к списку</button>
    <h1>${escapeHtml(product.title)}</h1>
    <div class="gallery">${gallery}</div>
    <p class="price-line"><strong>${priceLabel(product)}</strong> <span class="muted">· ${stockLabel(product)}</span></p>
    ${product.description ? `<p>${escapeHtml(product.description)}</p>` : ""}
    <a class="btn" href="#home">Оставить заявку</a>
    <p class="muted small">Заявка уходит менеджеру с общей формой на главной.</p>`;
}

const SERIES_ORDER = ["E", "F", "G", "U", "Другие"];

function seriesChips(products) {
  const found = new Set(products.flatMap((p) => p.series));
  const list = SERIES_ORDER.filter((s) => found.has(s));
  if (!list.length) return "";
  return `
    <div class="chips chips--sub" role="tablist">
      <button class="chip ${state.series === null ? "chip--active" : ""}" data-series="">Все кузова</button>
      ${list.map((s) => `
        <button class="chip ${state.series === s ? "chip--active" : ""}" data-series="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join("")}
    </div>`;
}

async function listView(categories) {
  const all = await getProductsWithSeries({ categoryId: state.categoryId });
  const products = state.series ? all.filter((p) => p.series.includes(state.series)) : all;
  return `
    <h1>Каталог</h1>
    ${chips(categories)}
    ${seriesChips(all)}
    ${productGrid(products)}`;
}

export default {
  theme: "light",

  async render() {
    if (state.productId) {
      const product = await getProduct(state.productId);
      if (product) {
        const images = await getProductImages(product.id);
        return productView(product, images);
      }
      state.productId = null;
    }
    const categories = await getCategories();
    return listView(categories);
  },

  async mount(root) {
    // Обработчик вешаем один раз: outlet остаётся тем же элементом между переходами
    if (root.dataset.catalogWired) return;
    root.dataset.catalogWired = "1";
    root.addEventListener("click", (event) => {
      const cat = event.target.closest("[data-cat]");
      const prod = event.target.closest("[data-product]");
      const back = event.target.closest("[data-back]");
      const series = event.target.closest("[data-series]");
      if (cat) {
        state.categoryId = cat.dataset.cat || null;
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
