// Главная: баннер, категории, подбор по автомобилю, популярные товары.
// Данные — только через repository.js. Заглушки используются, пока нет изображений.

import {
  getCategories,
  getPopularProducts,
} from "../data/repository.js";
import { escapeHtml } from "../core/dom.js";
import { getWebApp } from "../core/telegram.js";

const LEAD_ENDPOINT = "/api/lead";

// Форма заявки без привязки к товару (каталог пока пуст). Заявка уходит на сервер вместе с подписью Telegram.
function leadBlock() {
  return `
    <section class="panel" id="lead">
      <h2 class="panel__title">Оставить заявку</h2>
      <p class="muted">Напишите, что нужно, и менеджер свяжется с вами.</p>
      <form id="lead-form" class="lead-form" novalidate>
        <label class="field">
          <span>Телефон или @username</span>
          <input id="lead-contact" name="contact" type="text" autocomplete="off" maxlength="100" required>
        </label>
        <label class="field">
          <span>Комментарий (необязательно)</span>
          <textarea id="lead-comment" name="comment" rows="3" maxlength="500"></textarea>
        </label>
        <button id="lead-submit" class="btn" type="submit">Отправить заявку</button>
        <p id="lead-status" class="lead-status" role="status" aria-live="polite"></p>
      </form>
    </section>`;
}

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

function popularBlock(products) {
  if (!products.length) {
    return `
      <section class="panel">
        <h2 class="panel__title">Популярные товары</h2>
        <p class="muted">Товары, которые покупатели выбирают чаще всего, появятся здесь.</p>
      </section>`;
  }
  return `
    <section class="panel">
      <h2 class="panel__title">Популярные товары</h2>
      <div class="product-row">
        ${products.map((p) => `
          <a class="product-card" href="#catalog">
            <div class="product-card__art" aria-hidden="true"></div>
            <strong>${escapeHtml(p.title)}</strong>
            <small class="muted">${p.price_type === "fixed" ? `${escapeHtml(p.price)} ${escapeHtml(p.currency)}` : "По запросу"}</small>
          </a>`).join("")}
      </div>
    </section>`;
}

// Отправка заявки. Статус «отправлено» показываем только после ответа сервера с ok: true.
function wireLeadForm(root) {
  const form = root.querySelector("#lead-form");
  if (!form) return;
  const contact = root.querySelector("#lead-contact");
  const comment = root.querySelector("#lead-comment");
  const submit = root.querySelector("#lead-submit");
  const status = root.querySelector("#lead-status");

  const messages = {
    invalid_contact: "Укажите телефон или @username (от 3 символов).",
    no_init: "Telegram не передал данные входа. Закройте приложение и откройте его снова кнопкой бота.",
    bad_sign: "Сервер не подтвердил вход в Telegram. Сообщите разработчику: код bad_sign.",
    config: "Сервер не настроен: не добавлен токен бота. Сообщите разработчику: код config.",
    save_failed: "Не удалось сохранить заявку. Попробуйте ещё раз позже.",
    network: "Нет связи с сервером. Проверьте интернет и попробуйте снова.",
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = contact.value.trim();
    if (value.length < 3) {
      status.textContent = messages.invalid_contact;
      return;
    }

    submit.disabled = true;
    status.textContent = "Отправляем…";
    try {
      const initData = getWebApp()?.initData || "";
      const res = await fetch(LEAD_ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initData, contact: value, comment: comment.value.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        status.textContent = "Заявка отправлена. Менеджер свяжется с вами.";
        form.reset();
      } else {
        status.textContent = messages[data.error] || messages.save_failed;
      }
    } catch {
      status.textContent = messages.network;
    } finally {
      submit.disabled = false;
    }
  });
}

export default {
  theme: "dark",

  async render() {
    const [categories, popular] = await Promise.all([
      getCategories(),
      getPopularProducts(6),
    ]);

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

      ${popularBlock(popular)}

      ${leadBlock()}
    `;
  },

  // Подключаем выпадающие списки подбора после отрисовки
  async mount(root) {
    wireLeadForm(root);
  },
};
