// Сжатие фото перед загрузкой: уменьшаем до MAX_SIDE по большей стороне и кодируем в WebP.
// Если браузер не умеет WebP (Safari) — JPEG. Если результат больше исходника — отдаём исходный файл.

const MAX_SIDE = 1000;
const QUALITY = 0.85;

function encode(canvas, type) {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), type, QUALITY));
}

export async function compressImage(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();

    let blob = await encode(canvas, "image/webp");
    if (!blob || blob.type !== "image/webp") blob = await encode(canvas, "image/jpeg");
    if (!blob || blob.size >= file.size) return file;

    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    return new File([blob], `photo.${ext}`, { type: blob.type });
  } catch {
    // Не удалось открыть или сжать — грузим как есть, сервер сам проверит тип и размер
    return file;
  }
}
