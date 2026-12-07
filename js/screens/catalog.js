import { getCategories } from "../data/repository.js";
import { escapeHtml } from "../core/dom.js";

export default {
  theme: "light",
  async render() {
    const categories = await getCategories();
    return `
      <h1>Каталог</h1>
      <div class="grid">
        ${categories.map((c) => `
          <div class="tile">
            <span class="dot"></span>
            <strong>${escapeHtml(c.title)}</strong>
            <small class="muted">${escapeHtml(c.note)}</small>
          </div>`).join("")}
      </div>
      <p class="muted">Товары появятся после заполнения каталога (этап 4).</p>
    `;
  },
};
