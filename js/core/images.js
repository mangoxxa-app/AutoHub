// Фото, которое не загрузилось, заменяем фирменной заглушкой AUTO HUB.
// Слушатель стоит на корне экрана в фазе перехвата: ошибки загрузки не всплывают.

export function enableImageFallback(root) {
  if (root.dataset.imgFallback) return;
  root.dataset.imgFallback = "1";
  root.addEventListener(
    "error",
    (event) => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement)) return;
      const box = document.createElement("div");
      box.className = `${img.className} img-fallback`.trim();
      box.setAttribute("role", "img");
      box.setAttribute("aria-label", img.alt || "Фото недоступно");
      box.textContent = "AUTO HUB";
      img.replaceWith(box);
    },
    true
  );
}
