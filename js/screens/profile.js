// Профиль: Telegram-имя, «Мой автомобиль» (для подбора в каталоге) и управление для менеджера.

import { getTelegramUser } from "../core/telegram.js";
import { escapeHtml } from "../core/dom.js";
import { isManager } from "../data/admin-api.js";
import { getBrands, getModels, getGenerations } from "../data/repository.js";
import { getMyCar, setMyCar, clearMyCar } from "../core/my-car-store.js";

function carSection(car) {
  if (!car) {
    return `
      <section class="tile car-box">
        <strong>Мой автомобиль</strong>
        <small class="muted">Выберите авто, и в каталоге появится фильтр «Мой авто».</small>
        <button class="btn" type="button" data-car-edit>Выбрать автомобиль</button>
      </section>`;
  }
  const gen = car.generationName && car.generationName !== "Все поколения" ? ` · ${car.generationName}` : "";
  return `
    <section class="tile car-box">
      <strong>Мой автомобиль</strong>
      <span class="car-box__name">${escapeHtml(car.brandName)} · ${escapeHtml(car.modelName)}${escapeHtml(gen)}</span>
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
      <label class="field"><span>Модель</span><select name="model" required disabled><option value="">Сначала марка</option></select></label>
      <label class="field"><span>Поколение</span><select name="generation" disabled><option value="">Сначала модель</option></select></label>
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
    return `
      <div class="profile-screen">
        <h1>Профиль</h1>
        <div class="tile profile-card">
          <strong>${escapeHtml(name)}</strong>
          <small class="muted">${escapeHtml(hint)}</small>
        </div>
        <div data-car-slot>${carSection(getMyCar())}</div>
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
      const { brand, model, generation } = form.elements;
      if (event.target === brand) {
        fillOptions(model, [], "Сначала марка");
        fillOptions(generation, [], "Сначала модель");
        model.disabled = generation.disabled = true;
        if (brand.value) {
          fillOptions(model, await getModels(brand.value), "Выберите модель");
          model.disabled = false;
        }
      }
      if (event.target === model) {
        fillOptions(generation, [], "Сначала модель");
        generation.disabled = true;
        if (model.value) {
          fillOptions(generation, await getGenerations(model.value), "Все поколения");
          generation.disabled = false;
        }
      }
      form.querySelector("[type=submit]").disabled = !(brand.value && model.value);
    });

    root.addEventListener("submit", (event) => {
      if (!inProfile(event) || !event.target.matches("[data-car-form]")) return;
      event.preventDefault();
      const form = event.target;
      const { brand, model, generation } = form.elements;
      const status = form.querySelector(".lead-status");
      if (!brand.value || !model.value) {
        status.textContent = "Выберите марку и модель.";
        return;
      }
      const genOpt = generation.selectedOptions[0];
      setMyCar({
        brandName: brand.selectedOptions[0].textContent,
        modelId: model.value,
        modelName: model.selectedOptions[0].textContent,
        generationName: generation.value ? genOpt.textContent : "Все поколения",
      });
      slot().innerHTML = carSection(getMyCar());
    });
  },
};
