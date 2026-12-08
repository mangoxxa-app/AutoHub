// Главная: баннер, категории и короткая инструкция «Как заказать».
// Данные — только через repository.js.

import { getCategories } from "../data/repository.js";
import { escapeHtml } from "../core/dom.js";

const MANAGER_URL = "https://t.me/AutoHub_MANAGER";

function categoryArt(category) {
  if (category.image_url) {
    return `<div class="cat-art" style="background-image:url('${escapeHtml(category.image_url)}')"></div>`;
  }
  return `<div class="cat-art cat-art--empty" aria-hidden="true"></div>`;
}

function categoriesBlock(categories) {
  if (!categories.length) {
    return `<p class="muted">Категории пока не добавлены.</p>`;
  }
  return `
    <div class="cat-grid">
      ${categories.map((c) => `
        <a class="cat-tile" href="#catalog" aria-label="${escapeHtml(c.title)}">
          ${categoryArt(c)}
          <span class="cat-tile__title">
            <strong>${escapeHtml(c.title)}</strong>
            ${c.note ? `<small class="cat-tile__note">${escapeHtml(c.note)}</small>` : ""}
          </span>
        </a>`).join("")}
    </div>`;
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

function infoBlock() {
  return `
    <section class="panel info">
      <h2 class="panel__title">Доставка и гарантия</h2>
      <ul class="info__list">
        <li><strong>Доставка</strong><span class="muted">товары под заказ привозим примерно за 3 недели</span></li>
        <li><strong>Гарантия</strong><span class="muted">3 месяца на товар</span></li>
      </ul>
      <a class="btn btn--ghost" href="${MANAGER_URL}" target="_blank" rel="noopener">Написать менеджеру</a>
    </section>`;
}

export default {
  theme: "dark",

  async render() {
    const categories = await getCategories();

    return `
      <section class="hero hero--car">
        <div class="hero__glow" aria-hidden="true"></div>
        <p class="hero__kicker">AUTO HUB</p>
        <h1>Детали, которые меняют характер авто</h1>
        <p class="muted">Рули, обвесы, оптика и запчасти под вашу модель</p>
        <a class="btn" href="#catalog">Открыть каталог</a>
      </section>

      <h2>Категории</h2>
      ${categoriesBlock(categories)}

      ${howBlock()}

      ${infoBlock()}
    `;
  },
};
