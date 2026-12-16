// AUTO HUB — серверная часть (Cloudflare Worker).
// Статика отдаётся через env.ASSETS. Маршруты /api/* обрабатывает этот файл.
// Секреты (только в настройках Cloudflare, не в коде):
//   BOT_TOKEN            — токен отдельного бота AUTO HUB
//   SUPABASE_SECRET_KEY  — секретный ключ Supabase (записи заявок, только на сервере)
//   MANAGER_CHAT_ID      — Telegram ID менеджера (получает заявки, имеет доступ к админке)
// Публичные значения: SUPABASE_URL (как в js/core/config.js)

import { verifyInitData } from "./initdata.js";
import { handleAdmin } from "./admin.js";
import { handleMe } from "./me.js";
import { handleWebhook } from "./tg.js";

const SUPABASE_URL = "https://ysuxvoltsmxyzynwpylo.supabase.co";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function validateLead(body) {
  const contact = typeof body.contact === "string" ? body.contact.trim() : "";
  const comment = typeof body.comment === "string" ? body.comment.trim() : "";
  const productId = body.product_id ?? null;
  const productTitle = typeof body.product_title === "string" ? body.product_title.trim().slice(0, 200) : null;
  // order — заказ товара; notify — «сообщить, когда появится» (только для конкретного товара)
  const kind = body.kind === "notify" ? "notify" : "order";
  if (contact.length < 3 || contact.length > 100) return { error: "contact" };
  if (comment.length > 500) return { error: "comment" };
  if (productId !== null && (typeof productId !== "string" || !UUID_RE.test(productId))) return { error: "product" };
  if (kind === "notify" && productId === null) return { error: "product" };
  return { value: { kind, contact, comment: comment || null, productId, productTitle: productTitle || null } };
}

async function saveLead(env, row) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/leads`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SECRET_KEY,
      authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
      "content-type": "application/json",
      prefer: "return=representation",
    },
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`supabase ${res.status}`);
  const [saved] = await res.json();
  return saved;
}

// Открытый запрос этого клиента на этот товар (чтобы не плодить дубли)
async function findOpenNotify(env, productId, userId) {
  const q = `leads?select=id&kind=eq.notify&status=eq.new&product_id=eq.${encodeURIComponent(productId)}&telegram_user_id=eq.${encodeURIComponent(userId)}&limit=1`;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${q}`, {
    headers: { apikey: env.SUPABASE_SECRET_KEY, authorization: `Bearer ${env.SUPABASE_SECRET_KEY}` },
  });
  if (!res.ok) throw new Error(`supabase ${res.status}`);
  const rows = await res.json();
  return rows[0] || null;
}

async function notifyManager(env, lead, user) {
  const who = user?.username ? `@${user.username}` : (user?.first_name || "клиент");
  const isNotify = lead.kind === "notify";
  const text =
    (isNotify
      ? `<b>Запрос: сообщить о поступлении</b>\nКлиент ждёт, когда товар появится в наличии.\n`
      : `<b>Новая заявка AUTO HUB</b>\n`) +
    `Товар: ${escapeHtml(lead.product_title_snapshot || "не указан")}\n` +
    `Контакт: ${escapeHtml(lead.contact)}\n` +
    `Клиент: ${escapeHtml(who)}\n` +
    (lead.comment ? `Комментарий: ${escapeHtml(lead.comment)}\n` : "") +
    `Номер заявки: ${lead.id}`;
  const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: env.MANAGER_CHAT_ID, text, parse_mode: "HTML" }),
  });
  return res.ok;
}

async function handleLead(request, env) {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "body" }, 400);
  }

  // Личность клиента берётся только из подписанного initData, а не из тела запроса
  if (!env.BOT_TOKEN) return json({ error: "config" }, 500);
  if (!body.initData) return json({ error: "no_init" }, 401);
  const session = await verifyInitData(body.initData, env.BOT_TOKEN);
  if (!session) return json({ error: "bad_sign" }, 401);

  const check = validateLead(body);
  if (check.error) return json({ error: `invalid_${check.error}` }, 400);

  if (check.value.kind === "notify" && session.user?.id) {
    try {
      const dup = await findOpenNotify(env, check.value.productId, session.user.id);
      // Повторный запрос не создаём и менеджера не дёргаем: запрос уже принят
      if (dup) return json({ ok: true, id: dup.id, notified: false, existing: true });
    } catch {
      return json({ error: "save_failed" }, 502);
    }
  }
  const row = {
    ...(check.value.kind === "notify" ? { kind: "notify" } : {}),
    telegram_user_id: session.user?.id ?? null,
    product_id: check.value.productId,
    product_title_snapshot: check.value.productTitle,
    contact: check.value.contact,
    comment: check.value.comment,
    status: "new",
  };

  let saved;
  try {
    saved = await saveLead(env, row);
  } catch {
    // Заявка не сохранена — честно говорим об этом, без «фиктивного» успеха
    return json({ error: "save_failed" }, 502);
  }

  let notified = false;
  try {
    notified = await notifyManager(env, { ...saved, kind: check.value.kind, product_title_snapshot: row.product_title_snapshot }, session.user);
  } catch {
    notified = false;
  }
  return json({ ok: true, id: saved.id, notified });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/lead") return handleLead(request, env);
    if (url.pathname.startsWith("/api/admin/")) return handleAdmin(request, env, url.pathname.slice("/api/admin/".length));
    if (url.pathname.startsWith("/api/me/")) return handleMe(request, env, url.pathname.slice("/api/me/".length));
    if (url.pathname === "/api/tg/webhook") return handleWebhook(request, env);
    if (url.pathname.startsWith("/api/")) return json({ error: "not_found" }, 404);
    return env.ASSETS.fetch(request);
  },
};
