// Главная: баннер, категории и короткая инструкция «Как заказать».
// Данные — только через repository.js.

import { getCategories, getProductsWithSeries } from "../data/repository.js";
import { escapeHtml } from "../core/dom.js";
import { toggleFavorite } from "../core/favorites-store.js";
import { setFavoriteRemote } from "../data/me-api.js";

function categoryArt(category) {
  if (category.image_url) {
    return `<img class="cat-art" src="${escapeHtml(category.image_url)}" alt="" loading="lazy">`;
  }
  return `<div class="cat-art cat-art--empty" aria-hidden="true"></div>`;
}

// Композиция: первая и последняя плитки во всю ширину, между ними пары
function tileClass(index, total) {
  const wide = index === 0 || index === total - 1;
  return wide ? "cat-tile cat-tile--wide" : "cat-tile";
}

function categoriesBlock(categories) {
  if (!categories.length) {
    return `<p class="muted">Категории пока не добавлены.</p>`;
  }
  return `
    <div class="cat-grid">
      ${categories.map((c, i) => `
        <a class="${tileClass(i, categories.length)}" href="#catalog" aria-label="${escapeHtml(c.title)}">
          ${categoryArt(c)}
          <span class="cat-tile__num">${String(i + 1).padStart(2, "0")}</span>
          <span class="cat-tile__title">
            <strong>${escapeHtml(c.title)}</strong>
            ${c.note ? `<small class="cat-tile__note">${escapeHtml(c.note)}</small>` : ""}
          </span>
        </a>`).join("")}
    </div>`;
}

// Ряд товаров для главной: карточки из каталога (загружаем модуль каталога только при нужде)
async function productsRow(title, products) {
  if (!products.length) return "";
  const { productCard, loadMoney } = await import("./catalog.js");
  await loadMoney();
  return `
    <section class="home-row">
      <h2>${escapeHtml(title)}</h2>
      <div class="row-products">${products.map((p) => `<div class="row-products__item">${productCard(p)}</div>`).join("")}</div>
    </section>`;
}

function howBlock() {
  return `
    <section class="panel how">
      <h2 class="panel__title">Как заказать</h2>
      <ol class="how__steps">
        <li><strong>Выберите товар</strong><span class="muted">по марке и кузову авто в каталоге</span></li>
        <li><strong>Нажмите «Заказать»</strong><span class="muted">укажите опции и контакт</span></li>
        <li><strong>Менеджер свяжется</strong><span class="muted">уточнит наличие и сроки</span></li>
      </ol>
    </section>`;
}

export default {
  theme: "dark",

  async render() {
    const [categories, popular, fresh] = await Promise.all([
      getCategories(),
      getProductsWithSeries({ popularOnly: true, limit: 8 }),
      getProductsWithSeries({ limit: 8 }),
    ]);
    const rows = [
      await productsRow("Популярные", popular),
      await productsRow("Недавно добавленные", fresh.slice(0, 8)),
    ].join("");

    return `
      <section class="hero hero--car">
        <p class="hero__mark" aria-hidden="true">AUTO<span>HUB</span></p>
        <p class="hero__kicker">Каталог автотоваров</p>
        <h1>Характер авто — в деталях</h1>
        <p class="muted">Рули, обвесы, оптика и запчасти под вашу модель</p>
        <a class="btn" href="#catalog">Открыть каталог</a>
      </section>

      <h2>Категории</h2>
      ${categoriesBlock(categories)}

      ${rows}

      ${howBlock()}

    `;
  },

  async mount(root) {
    // Один раз на outlet; события только внутри главной
    if (root.dataset.homeWired) return;
    root.dataset.homeWired = "1";
    const inHome = (event) => Boolean(event.target.closest?.(".home-row"));
    root.addEventListener("click", async (event) => {
      if (!inHome(event)) return;
      const fav = event.target.closest("[data-fav]");
      if (fav) {
        const on = toggleFavorite(fav.dataset.fav);
        fav.setAttribute("aria-pressed", String(on));
        setFavoriteRemote(fav.dataset.fav, on);
        return;
      }
      const prod = event.target.closest("[data-product]");
      if (prod) {
        const { openProduct } = await import("./catalog.js");
        openProduct(prod.dataset.product);
        location.hash = "#catalog";
      }
    });
  },
};
