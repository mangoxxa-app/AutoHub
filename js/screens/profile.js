// Профиль: Telegram-имя, «Мой автомобиль» (для подбора в каталоге) и управление для менеджера.

import { getTelegramUser } from "../core/telegram.js";
import { escapeHtml } from "../core/dom.js";
import { isManager } from "../data/admin-api.js";
import { getBrands, getFamilies } from "../data/repository.js";
import { getMyCar, setMyCar, clearMyCar } from "../core/my-car-store.js";
import { getFavorites } from "../core/favorites-store.js";
import { fetchMyLeads } from "../data/me-api.js";

const LEAD_STATUS_LABEL = { new: "Новая", in_progress: "В работе", done: "Выполнена", cancelled: "Отменена" };

function leadsBlock(items) {
  if (!items) return "";
  if (!items.length) return `<section class="tile leads-box"><strong>Мои заявки</strong><small class="muted">Заявок пока нет.</small></section>`;
  return `<section class="tile leads-box"><strong>Мои заявки</strong>${items.map((i) => `<div class="lead-row"><span>${escapeHtml(i.title)}</span><small class="muted">${escapeHtml(LEAD_STATUS_LABEL[i.status] || i.status)} · ${escapeHtml(new Date(i.created_at).toLocaleDateString("ru-RU"))}</small></div>`).join("")}</section>`;
}

const MANAGER_URL = "https://t.me/AutoHub_MANAGER";

// Строка выбранного авто: «BMW · 5 серия · F» или «Audi · A4»
function carLabel(car) {
  return [car.brandName, car.family, car.body].filter(Boolean).join(" · ");
}

function carSection(car) {
  if (!car) {
    return `
      <section class="tile car-box">
        <strong>Мой автомобиль</strong>
        <small class="muted">Выберите авто, и в каталоге появится фильтр «Мой авто».</small>
        <button class="btn" type="button" data-car-edit>Выбрать автомобиль</button>
      </section>`;
  }
  return `
    <section class="tile car-box">
      <strong>Мой автомобиль</strong>
      <span class="car-box__name">${escapeHtml(carLabel(car))}</span>
      <div class="car-box__actions">
        <button class="btn btn--ghost" type="button" data-car-edit>Изменить</button>
        <button class="link-back" type="button" data-car-clear>Убрать</button>
      </div>
    </section>`;
}

function carForm() {
  return `
    <form class="tile car-box car-form" data-car-form>
      <strong>Мой автомобиль</strong>
      <label class="field"><span>Марка</span><select name="brand" required><option value="">Загрузка…</option></select></label>
      <label class="field"><span>Модель</span><select name="family" required disabled><option value="">Сначала марка</option></select></label>
      <label class="field" data-body-field hidden><span>Кузов</span><select name="body"></select></label>
      <div class="car-box__actions">
        <button class="btn" type="submit" disabled>Сохранить</button>
        <button class="link-back" type="button" data-car-cancel>Отмена</button>
      </div>
      <p class="lead-status" role="status" aria-live="polite"></p>
    </form>`;
}

function fillOptions(select, items, placeholder) {
  select.innerHTML = `<option value="">${escapeHtml(placeholder)}</option>`
    + items.map((i) => `<option value="${escapeHtml(i.id)}">${escapeHtml(i.name)}</option>`).join("");
}

export default {
  theme: "dark",

  async render() {
    const user = getTelegramUser();
    const name = user
      ? [user.first_name, user.last_name].filter(Boolean).join(" ")
      : "Гость";
    const hint = user ? "Вход через Telegram" : "Откройте приложение из Telegram";
    // Раздел управления виден только менеджеру (проверку делает сервер)
    const manager = user ? await isManager() : false;
    const leads = user ? await fetchMyLeads() : null;
    return `
      <div class="profile-screen">
        <h1>Профиль</h1>
        <div class="tile profile-card">
          <span class="avatar" aria-hidden="true">${escapeHtml((name || "?").trim().charAt(0).toUpperCase())}</span>
          <strong>${escapeHtml(name)}</strong>
          <small class="muted">${escapeHtml(hint)}</small>
        </div>
        <div data-car-slot>${carSection(getMyCar())}</div>
        ${leadsBlock(leads)}
        <a class="tile profile-link" href="#favorites">
          <span>
            <strong>Избранное</strong>
            <small class="muted">Сохранено товаров: ${getFavorites().length}</small>
          </span>
        </a>
        <a class="btn btn--ghost" href="${MANAGER_URL}" target="_blank" rel="noopener">Написать менеджеру</a>
        ${manager ? `<a class="btn" href="#admin">Управление каталогом</a>` : ""}
      </div>`;
  },

  async mount(root) {
    // Один раз на outlet; события проверяем, чтобы не мешать другим экранам
    if (root.dataset.profileWired) return;
    root.dataset.profileWired = "1";
    const inProfile = (event) => Boolean(event.target.closest?.(".profile-screen"));
    const slot = () => root.querySelector("[data-car-slot]");

    root.addEventListener("click", async (event) => {
      if (!inProfile(event)) return;
      if (event.target.closest("[data-car-edit]")) {
        slot().innerHTML = carForm();
        const form = slot().querySelector("[data-car-form]");
        const brandSel = form.elements.brand;
        try {
          fillOptions(brandSel, await getBrands(), "Выберите марку");
          brandSel.disabled = false;
        } catch {
          brandSel.innerHTML = `<option value="">Не удалось загрузить марки</option>`;
        }
        return;
      }
      if (event.target.closest("[data-car-cancel]")) {
        slot().innerHTML = carSection(getMyCar());
        return;
      }
      if (event.target.closest("[data-car-clear]")) {
        clearMyCar();
        slot().innerHTML = carSection(null);
      }
    });

    root.addEventListener("change", async (event) => {
      if (!inProfile(event) || !event.target.closest("[data-car-form]")) return;
      const form = event.target.form;
      const { brand, family, body } = form.elements;
      const bodyField = form.querySelector("[data-body-field]");
      if (event.target === brand) {
        fillOptions(family, [], "Сначала марка");
        family.disabled = true;
        bodyField.hidden = true;
        fillOptions(body, [], "");
        if (brand.value) {
          const list = await getFamilies(brand.value);
          fillOptions(family, list.map((f) => ({ id: f.family, name: f.family, bodies: f.bodies })), "Выберите модель");
          family.disabled = false;
          family.dataset.bodies = JSON.stringify(Object.fromEntries(list.map((f) => [f.family, f.bodies])));
        }
      }
      if (event.target === family) {
        const bodies = JSON.parse(family.dataset.bodies || "{}")[family.value] || [];
        // Кузов спрашиваем, только если у модели несколько кузовов (BMW)
        bodyField.hidden = bodies.length < 2;
        fillOptions(body, bodies.map((b) => ({ id: b, name: b })), "Выберите кузов");
        body.required = bodies.length >= 2;
      }
      form.querySelector("[type=submit]").disabled = !(brand.value && family.value && (!bodyField.hidden ? body.value : true));
      if (event.target === body) form.querySelector("[type=submit]").disabled = !body.value;
    });

    root.addEventListener("submit", (event) => {
      if (!inProfile(event) || !event.target.matches("[data-car-form]")) return;
      event.preventDefault();
      const form = event.target;
      const { brand, family, body } = form.elements;
      const status = form.querySelector(".lead-status");
      if (!brand.value || !family.value) {
        status.textContent = "Выберите марку и модель.";
        return;
      }
      const bodyVisible = !form.querySelector("[data-body-field]").hidden;
      if (bodyVisible && !body.value) {
        status.textContent = "Выберите кузов.";
        return;
      }
      setMyCar({
        brandName: brand.selectedOptions[0].textContent,
        family: family.value,
        body: bodyVisible ? body.value : null,
      });
      slot().innerHTML = carSection(getMyCar());
    });
  },
};
