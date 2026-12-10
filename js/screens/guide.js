// Инструкция: как заказать, доставка, гарантия, установка, частые вопросы.
// Статический текст, без запросов к базе. Ссылка на менеджера — в конце.

const MANAGER_URL = "https://t.me/AutoHub_MANAGER";

const faq = [
  {
    q: "Как выбрать руль под свою машину?",
    a: "Откройте каталог и выберите марку, а для BMW ещё и кузов (E, F, G, U). Если нужной модели нет в списке, напишите менеджеру.",
  },
  {
    q: "Есть ли руль с подогревом?",
    a: "Да, такие рули есть отдельными товарами в каталоге. Подогрев стоит дороже, например от 750 BYN.",
  },
  {
    q: "Какие бывают цвета рамки?",
    a: "Чёрная и серебристая. Цвет рамки указан в названии каждого товара.",
  },
  {
    q: "Вы устанавливаете руль?",
    a: "Нет, мы не ставим руль сами. Установить можно самостоятельно или у мастера.",
  },
  {
    q: "Сколько ждать товар?",
    a: "Товары под заказ привозим примерно за 3 недели. Точный срок менеджер уточнит при заявке.",
  },
  {
    q: "Что будет, если руль не подошёл?",
    a: "Напишите менеджеру: вместе разберёмся с вариантом. Гарантия на товар — 3 месяца.",
  },
];

function section(title, body) {
  return `
    <section class="panel">
      <h2 class="panel__title">${title}</h2>
      ${body}
    </section>`;
}

export default {
  theme: "dark",

  async render() {
    return `
      <div class="guide-screen"><h1>Инструкция</h1>

      ${section("Как заказать", `
        <ol class="how__steps">
          <li><strong>Выберите товар</strong><span class="muted">по марке и кузову авто в каталоге</span></li>
          <li><strong>Нажмите «Заказать»</strong><span class="muted">оставьте контакт для связи</span></li>
          <li><strong>Менеджер свяжется</strong><span class="muted">уточнит наличие и сроки</span></li>
        </ol>`)}

      ${section("Доставка и гарантия", `
        <ul class="info__list">
          <li><strong>Доставка</strong><span class="muted">товары под заказ привозим примерно за 3 недели</span></li>
          <li><strong>Гарантия</strong><span class="muted">3 месяца на товар</span></li>
        </ul>`)}

      ${section("Частые вопросы", `
        <div class="faq">
          ${faq.map((item) => `
            <details class="faq__item">
              <summary>${item.q}</summary>
              <p class="muted">${item.a}</p>
            </details>`).join("")}
        </div>`)}

      <a class="btn" href="${MANAGER_URL}" target="_blank" rel="noopener">Написать менеджеру</a>
      </div>
    `;
  },
};
