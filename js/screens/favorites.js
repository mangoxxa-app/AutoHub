// Избранное: товары, которые пользователь отметил сердечком. Список хранится на устройстве.

import { getProductsWithSeries } from "../data/repository.js";
import { getFavorites, toggleFavorite, setFavorites } from "../core/favorites-store.js";
import { fetchFavoriteIds, setFavoriteRemote } from "../data/me-api.js";
import { productCard, openProduct, loadMoney } from "./catalog.js";

function emptyState() {
  return `
    <div class="fav-empty">
      <span class="fav-empty__ring" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/></svg>
      </span>
      <h2>Пока пусто</h2>
      <p class="muted">Отмечайте сердечком товары, к которым хотите вернуться. Они сохранятся здесь.</p>
      <a class="btn" href="#catalog">Перейти в каталог</a>
    </div>`;
}

export default {
  theme: "dark",

  async render() {
    // Если вход через Telegram, сервер — источник правды; иначе берём локальный список
    const remote = await fetchFavoriteIds();
    if (remote) setFavorites(remote);
    await loadMoney();
    const ids = getFavorites();
    let products = ids.length ? await getProductsWithSeries({ ids }) : [];
    // Новые избранные сверху
    const order = new Map(ids.map((id, i) => [id, i]));
    products = products.sort((a, b) => order.get(b.id) - order.get(a.id));
    const body = products.length
      ? `<div class="grid-products">${products.map(productCard).join("")}</div>`
      : emptyState();
    const count = products.length;
    const sub = count ? `<p class="fav-count">${count} ${count === 1 ? "товар" : count < 5 ? "товара" : "товаров"}</p>` : "";
    return `<div class="fav-screen"><h1>Избранное</h1>${sub}<div class="fav-list">${body}</div></div>`;
  },

  async mount(root) {
    // Один раз на outlet; события проверяем, чтобы не мешать каталогу и другим экранам
    if (root.dataset.favWired) return;
    root.dataset.favWired = "1";
    const inFav = (event) => Boolean(event.target.closest?.(".fav-screen"));

    root.addEventListener("click", (event) => {
      if (!inFav(event)) return;
      const fav = event.target.closest("[data-fav]");
      if (fav) {
        // Убираем товар из избранного и его карточку из списка
        const on = toggleFavorite(fav.dataset.fav);
        setFavoriteRemote(fav.dataset.fav, on);
        if (on) return;
        fav.closest(".p-card")?.remove();
        const list = root.querySelector(".fav-list");
        if (list && !list.querySelector(".p-card")) list.innerHTML = emptyState();
        return;
      }
      const prod = event.target.closest("[data-product]");
      if (prod) {
        openProduct(prod.dataset.product);
        location.hash = "#catalog";
      }
    });
  },
};
