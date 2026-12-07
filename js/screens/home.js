import { getCategories } from "../data/repository.js";
import { escapeHtml } from "../core/dom.js";

export default {
  theme: "dark",
  async render() {
    const categories = await getCategories();
    return `
      <section class="hero">
        <h1>Запчасти и товары для авто</h1>
        <p>Подбор по марке, модели и поколению</p>
        <a class="btn" href="#catalog">Открыть каталог</a>
      </section>
      <h2>Популярные категории</h2>
      <div class="grid">
        ${categories.map((c) => `
          <a class="tile" href="#catalog">
            <span class="dot"></span>
            <strong>${escapeHtml(c.title)}</strong>
            <small class="muted">${escapeHtml(c.note)}</small>
          </a>`).join("")}
      </div>
    `;
  },
};
