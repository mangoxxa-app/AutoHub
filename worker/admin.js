// AUTO HUB — команды менеджера в боте (Telegram webhook).
// Работают только из чата с MANAGER_CHAT_ID; остальным бот не отвечает.
// Команды:
//   /price SKU 750        — цена в BYN (товар с фиксированной ценой)
//   /hide SKU             — скрыть товар из каталога
//   /show SKU             — вернуть товар в каталог
//   фото с подписью SKU   — добавить фото товара (первое фото становится главным)
//   /help                 — список команд
// Секреты (Cloudflare): BOT_TOKEN, SUPABASE_SECRET_KEY, MANAGER_CHAT_ID, WEBHOOK_SECRET.

const SUPABASE_URL = "https://ysuxvoltsmxyzynwpylo.supabase.co";
const PHOTO_BUCKET = "product-photos";
const SKU_RE = /^[A-Za-z0-9-]{2,40}$/;
const PRICE_RE = /^\d{1,6}([.,]\d{1,2})?$/;

export const HELP_TEXT =
  "<b>Команды AUTO HUB</b>\n" +
  "/price SKU 750 — поменять цену (BYN)\n" +
  "/hide SKU — скрыть товар\n" +
  "/show SKU — показать товар\n" +
  "Фото с подписью SKU — добавить фото товара\n" +
  "SKU — код товара, например STW-M3-HEAT-BLK";

// Разбор текста команды. Возвращает {cmd, sku, price} или {error}.
export function parseCommand(text) {
  const parts = String(text || "").trim().split(/\s+/);
  const cmd = (parts[0] || "").toLowerCase().replace(/@\w+$/, "");
  if (cmd === "/help" || cmd === "/start") return { cmd: "help" };
  if (cmd === "/price") {
    const sku = parts[1];
    const price = (parts[2] || "").replace(",", ".");
    if (!SKU_RE.test(sku || "")) return { error: "Укажите код товара: /price STW-M3-BLK 750" };
    if (!PRICE_RE.test(parts[2] || "")) return { error: "Цена должна быть числом, например 750" };
    return { cmd: "price", sku, price: Number(price) };
  }
  if (cmd === "/hide" || cmd === "/show") {
    const sku = parts[1];
    if (!SKU_RE.test(sku || "")) return { error: `Укажите код товара: ${cmd} STW-M3-BLK` };
    return { cmd: cmd.slice(1), sku };
  }
  return { error: null };
}

function sbHeaders(env, extra = {}) {
  return {
    apikey: env.SUPABASE_SECRET_KEY,
    authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
    ...extra,
  };
}

async function findProduct(env, sku) {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/products?select=id,sku,title&sku=eq.${encodeURIComponent(sku)}&limit=1`,
    { headers: sbHeaders(env) }
  );
  if (!res.ok) throw new Error(`supabase ${res.status}`);
  const [row] = await res.json();
  return row ?? null;
}

async function patchProduct(env, sku, fields) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/products?sku=eq.${encodeURIComponent(sku)}`, {
    method: "PATCH",
    headers: sbHeaders(env, { "content-type": "application/json", prefer: "return=minimal" }),
    body: JSON.stringify(fields),
  });
  if (!res.ok) throw new Error(`supabase ${res.status}`);
}

async function countPhotos(env, productId) {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/product_images?select=id,is_main&product_id=eq.${encodeURIComponent(productId)}`,
    { headers: sbHeaders(env) }
  );
  if (!res.ok) throw new Error(`supabase ${res.status}`);
  const rows = await res.json();
  return { total: rows.length, hasMain: rows.some((r) => r.is_main) };
}

async function sendMessage(env, text) {
  await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: env.MANAGER_CHAT_ID, text, parse_mode: "HTML" }),
  });
}

async function handleText(env, text) {
  const parsed = parseCommand(text);
  if (parsed.error === null) return; // не команда — молчим
  if (parsed.error) return sendMessage(env, escapeHtml(parsed.error));
  if (parsed.cmd === "help") return sendMessage(env, HELP_TEXT);

  const product = await findProduct(env, parsed.sku);
  if (!product) return sendMessage(env, `Товар с кодом <b>${escapeHtml(parsed.sku)}</b> не найден.`);

  if (parsed.cmd === "price") {
    await patchProduct(env, parsed.sku, { price: parsed.price, price_type: "fixed" });
    return sendMessage(env, `Готово: ${escapeHtml(product.title)} — ${parsed.price} BYN`);
  }
  if (parsed.cmd === "hide" || parsed.cmd === "show") {
    const visible = parsed.cmd === "show";
    await patchProduct(env, parsed.sku, { is_visible: visible });
    return sendMessage(env, `${visible ? "Показан" : "Скрыт"}: ${escapeHtml(product.title)}`);
  }
}

// Фото: берём самое большое изображение из сообщения, кладём в bucket и привязываем к товару
async function handlePhoto(env, message) {
  const sku = (message.caption || "").trim();
  if (!SKU_RE.test(sku)) {
    return sendMessage(env, "Чтобы добавить фото, отправьте его с подписью — код товара, например STW-M3-BLK");
  }
  const product = await findProduct(env, sku);
  if (!product) return sendMessage(env, `Товар с кодом <b>${escapeHtml(sku)}</b> не найден.`);

  const largest = message.photo[message.photo.length - 1];
  const fileRes = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(largest.file_id)}`);
  const fileInfo = await fileRes.json();
  if (!fileInfo.ok) return sendMessage(env, "Не удалось получить фото из Telegram. Отправьте ещё раз.");

  const imgRes = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${fileInfo.result.file_path}`);
  if (!imgRes.ok) return sendMessage(env, "Не удалось скачать фото. Отправьте ещё раз.");
  const bytes = await imgRes.arrayBuffer();

  const storagePath = `${sku}/${Date.now()}.jpg`;
  const upload = await fetch(`${SUPABASE_URL}/storage/v1/object/${PHOTO_BUCKET}/${storagePath}`, {
    method: "POST",
    headers: sbHeaders(env, { "content-type": "image/jpeg" }),
    body: bytes,
  });
  if (!upload.ok) throw new Error(`storage ${upload.status}`);

  const { total, hasMain } = await countPhotos(env, product.id);
  const row = { product_id: product.id, storage_path: storagePath, is_main: !hasMain, sort_order: total };
  const ins = await fetch(`${SUPABASE_URL}/rest/v1/product_images`, {
    method: "POST",
    headers: sbHeaders(env, { "content-type": "application/json", prefer: "return=minimal" }),
    body: JSON.stringify(row),
  });
  if (!ins.ok) throw new Error(`supabase ${ins.status}`);
  return sendMessage(env, `Фото добавлено: ${escapeHtml(product.title)}${row.is_main ? " (главное)" : ""}`);
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Точка входа вебхука. Всегда отвечаем 200, чтобы Telegram не повторял обновление.
export async function handleBotUpdate(request, env) {
  const secret = request.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!env.WEBHOOK_SECRET || secret !== env.WEBHOOK_SECRET) return new Response("forbidden", { status: 403 });
  if (!env.BOT_TOKEN || !env.SUPABASE_SECRET_KEY || !env.MANAGER_CHAT_ID) return new Response("ok");

  let update;
  try {
    update = await request.json();
  } catch {
    return new Response("ok");
  }
  const message = update.message;
  // Только менеджер; для остальных — тишина
  if (!message || String(message.chat?.id) !== String(env.MANAGER_CHAT_ID)) return new Response("ok");

  try {
    if (message.photo?.length) await handlePhoto(env, message);
    else if (message.text) await handleText(env, message.text);
  } catch {
    await sendMessage(env, "Ошибка при сохранении в базу. Попробуйте ещё раз или проверьте товар.");
  }
  return new Response("ok");
}
