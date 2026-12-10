// AUTO HUB — бот: ответ на /start с кнопкой «Открыть каталог» и настройка кнопки меню.
// Секрет вебхука выводится из токена бота (SHA-256), отдельный секрет не нужен.

const API = (token, method) => `https://api.telegram.org/bot${token}/${method}`;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });
}

export async function webhookSecret(token) {
  const bytes = new TextEncoder().encode(`autohub-webhook:${token}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function welcomeKeyboard(appUrl) {
  return { inline_keyboard: [[{ text: "Открыть каталог", web_app: { url: appUrl } }]] };
}

// Вебхук Telegram: любое сообщение боту получает приветствие с кнопкой
export async function handleWebhook(request, env) {
  if (request.method !== "POST" || !env.BOT_TOKEN) return json({ ok: false }, 403);
  const secret = request.headers.get("x-telegram-bot-api-secret-token");
  if (secret !== (await webhookSecret(env.BOT_TOKEN))) return json({ ok: false }, 403);

  let update;
  try {
    update = await request.json();
  } catch {
    return json({ ok: true });
  }
  const chatId = update.message?.chat?.id;
  if (!chatId) return json({ ok: true });

  const appUrl = new URL(request.url).origin + "/";
  await fetch(API(env.BOT_TOKEN, "sendMessage"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: "Добро пожаловать в AUTO HUB! Нажмите кнопку, чтобы открыть каталог.",
      reply_markup: welcomeKeyboard(appUrl),
    }),
  }).catch(() => {});
  return json({ ok: true });
}

// Настройка бота из админки: вебхук и кнопка меню «Каталог»
export async function setupBot(env, origin) {
  if (!env.BOT_TOKEN) return { error: "config", status: 500 };
  const appUrl = origin + "/";
  const hook = await fetch(API(env.BOT_TOKEN, "setWebhook"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      url: `${origin}/api/tg/webhook`,
      secret_token: await webhookSecret(env.BOT_TOKEN),
      allowed_updates: ["message"],
    }),
  }).then((r) => r.json()).catch(() => ({ ok: false }));
  const menu = await fetch(API(env.BOT_TOKEN, "setChatMenuButton"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ menu_button: { type: "web_app", text: "Каталог", web_app: { url: appUrl } } }),
  }).then((r) => r.json()).catch(() => ({ ok: false }));
  // Описание в пустом чате, короткое описание в профиле бота и команда /start (появляется кнопка «Старт»)
  const JSONH = { "content-type": "application/json" };
  const about = await fetch(API(env.BOT_TOKEN, "setMyDescription"), {
    method: "POST", headers: JSONH,
    body: JSON.stringify({ description: "AUTO HUB — каталог рулей и деталей для BMW, Audi и Mercedes-Benz.\n\nНажмите «Старт» или кнопку «Каталог» внизу: фото, цены, наличие и подбор по вашему авто." }),
  }).then((r) => r.json()).catch(() => ({ ok: false }));
  await fetch(API(env.BOT_TOKEN, "setMyShortDescription"), {
    method: "POST", headers: JSONH,
    body: JSON.stringify({ short_description: "Каталог рулей и деталей BMW, Audi, Mercedes-Benz" }),
  }).catch(() => {});
  await fetch(API(env.BOT_TOKEN, "setMyCommands"), {
    method: "POST", headers: JSONH,
    body: JSON.stringify({ commands: [{ command: "start", description: "Открыть каталог" }] }),
  }).catch(() => {});
  if (!hook.ok || !menu.ok) return { error: "telegram", status: 502 };
  if (!about.ok) return { ok: true, warning: "description" };
  return { ok: true };
}
