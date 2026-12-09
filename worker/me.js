// AUTO HUB — личные данные пользователя: избранное и его заявки.
// Личность берётся только из подписанного initData (verifyInitData), а не из тела запроса.
// Запись и чтение идут через секретный ключ Supabase на сервере; клиент к таблицам напрямую не ходит.

import { verifyInitData } from "./initdata.js";

const SUPABASE_URL = "https://ysuxvoltsmxyzynwpylo.supabase.co";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEAD_STATUSES = new Set(["new", "in_progress", "done", "cancelled"]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function sbHeaders(env, extra = {}) {
  return { apikey: env.SUPABASE_SECRET_KEY, authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`, ...extra };
}

async function sb(env, path, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: sbHeaders(env, init.headers || {}),
  });
  if (!res.ok) throw new Error(`supabase_${res.status}`);
  return res.status === 204 ? null : res.json();
}

// Общая проверка: возвращает telegram_user_id или ответ с ошибкой
async function requireUser(request, env) {
  if (request.method !== "POST") return { response: json({ error: "method" }, 405) };
  let body;
  try {
    body = await request.json();
  } catch {
    return { response: json({ error: "body" }, 400) };
  }
  if (!env.BOT_TOKEN || !env.SUPABASE_SECRET_KEY) return { response: json({ error: "config" }, 500) };
  if (!body.initData) return { response: json({ error: "no_init" }, 401) };
  const session = await verifyInitData(body.initData, env.BOT_TOKEN);
  if (!session?.user?.id) return { response: json({ error: "bad_sign" }, 401) };
  return { userId: session.user.id, body };
}

async function listFavorites(env, userId) {
  const rows = await sb(env, `favorites?select=product_id&telegram_user_id=eq.${userId}&order=created_at.asc`);
  return json({ ok: true, ids: rows.map((r) => r.product_id) });
}

async function setFavorite(env, userId, body) {
  if (!UUID_RE.test(String(body.product_id || ""))) return json({ error: "invalid_product" }, 400);
  if (typeof body.on !== "boolean") return json({ error: "invalid_on" }, 400);
  const pid = body.product_id;
  if (body.on) {
    await sb(env, "favorites?on_conflict=telegram_user_id,product_id", {
      method: "POST",
      headers: { "content-type": "application/json", prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({ telegram_user_id: userId, product_id: pid }),
    });
  } else {
    await sb(env, `favorites?telegram_user_id=eq.${userId}&product_id=eq.${pid}`, { method: "DELETE" });
  }
  return json({ ok: true });
}

async function listLeads(env, userId) {
  const rows = await sb(
    env,
    `leads?select=id,product_title_snapshot,status,created_at&telegram_user_id=eq.${userId}&order=created_at.desc&limit=50`
  );
  return json({
    ok: true,
    items: rows.map((r) => ({
      id: r.id,
      title: r.product_title_snapshot || "Общий запрос",
      status: LEAD_STATUSES.has(r.status) ? r.status : "new",
      created_at: r.created_at,
    })),
  });
}

export async function handleMe(request, env, action) {
  const auth = await requireUser(request, env);
  if (auth.response) return auth.response;
  try {
    if (action === "favorites/list") return await listFavorites(env, auth.userId);
    if (action === "favorites/set") return await setFavorite(env, auth.userId, auth.body);
    if (action === "leads") return await listLeads(env, auth.userId);
    return json({ error: "not_found" }, 404);
  } catch {
    return json({ error: "save_failed" }, 502);
  }
}
