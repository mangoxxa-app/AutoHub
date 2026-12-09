// Мой автомобиль на устройстве (localStorage). Ошибки доступа к хранилищу не ломают экран.

const KEY = "autohub:my-car";

export function getMyCar() {
  try {
    const car = JSON.parse(localStorage.getItem(KEY) || "null");
    return car && car.modelId && car.brandName && car.modelName ? car : null;
  } catch {
    return null;
  }
}

export function setMyCar(car) {
  try {
    localStorage.setItem(KEY, JSON.stringify(car));
  } catch {
    /* хранилище недоступно: выбор только на время сессии */
  }
}

export function clearMyCar() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* см. выше */
  }
}
