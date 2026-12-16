// Локальный тест: заявки order/notify и уведомление при появлении товара. Все внешние вызовы — подмена fetch.
import worker from "./index.js";
import { buildInitData } from "./initdata.js";
const token = "123456:TEST_TOKEN_ONLY_FOR_LOCAL_TEST";
const env = { BOT_TOKEN: token, SUPABASE_SECRET_KEY: "k", MANAGER_CHAT_ID: "99" };
const pid = "11111111-1111-4111-8111-111111111111";
const calls = [];
let leadsDb = [];
let tgFail = new Set();
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  const body = init.body ? JSON.parse(init.body) : null;
  calls.push({ url, method: init.method || "GET", body });
  const J = (o, ok = true) => new Response(JSON.stringify(o), { status: ok ? 200 : 500 });
  if (url.includes("api.telegram.org")) return tgFail.has(String(body.chat_id)) ? J({}, false) : J({ ok: true });
  if (url.includes("/rest/v1/leads") && init.method === "POST") { const r = { id: "L" + (leadsDb.length + 1), ...body }; leadsDb.push(r); return J([r]); }
  if (url.includes("/rest/v1/leads") && (init.method || "GET") === "GET") {
    if (url.includes("select=id,telegram_user_id")) return J(leadsDb.filter((l) => l.kind === "notify" && l.status !== "done"));
    return J(leadsDb.filter((l) => l.kind === "notify" && l.status !== "done" && url.includes(`telegram_user_id=eq.${l.telegram_user_id}`)));
  }
  if (url.includes("/rest/v1/leads") && init.method === "PATCH") { const id = url.match(/id=eq\.(\w+)/)[1]; leadsDb.find((l) => l.id === id).status = body.status; return J(null); }
  if (url.includes("/rest/v1/products") && (init.method || "GET") === "GET") return J([{ stock_status: "soon", title: "Руль <X>" }]);
  if (url.includes("/rest/v1/products") && init.method === "PATCH") return J(null);
  return J({});
};
const res = [];
const t = (n, c) => { res.push(c); console.log(c ? "PASS" : "FAIL", n); };
const post = async (path, extra, user = { id: 7, username: "ivan" }) => {
  const initData = await buildInitData({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: "A", user: JSON.stringify(user) }, token);
  return worker.fetch(new Request("https://x" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ initData, ...extra }) }), env);
};
// обычный заказ: без kind в строке
let r = await post("/api/lead", { contact: "@ivan", comment: "c", product_id: pid, product_title: "Руль" });
t("заказ сохранён", r.status === 200 && (await r.json()).ok);
t("в заказе нет поля kind (работает и без миграции)", !("kind" in leadsDb[0]));
t("менеджер получил «Новая заявка»", calls.some((c) => c.url.includes("api.telegram.org") && c.body.text.includes("Новая заявка")));
// notify
calls.length = 0;
r = await post("/api/lead", { kind: "notify", contact: "@ivan", product_id: pid, product_title: "Руль" });
let j = await r.json();
t("notify сохранён с kind=notify", j.ok && leadsDb[1].kind === "notify" && leadsDb[1].telegram_user_id === 7);
t("менеджеру ушёл запрос о поступлении", calls.some((c) => c.url.includes("api.telegram.org") && c.body.text.includes("сообщить о поступлении")));
calls.length = 0;
r = await post("/api/lead", { kind: "notify", contact: "@ivan", product_id: pid, product_title: "Руль" });
j = await r.json();
t("повторный запрос не дублируется", j.ok && j.existing && leadsDb.length === 2 && !calls.some((c) => c.url.includes("api.telegram.org")));
r = await post("/api/lead", { kind: "notify", contact: "@ivan", product_id: null });
t("notify без товара отклонён", r.status === 400);
// второй клиент, у которого бот не может написать
await post("/api/lead", { kind: "notify", contact: "+375291112233", product_id: pid, product_title: "Руль" }, { id: 8 });
tgFail = new Set(["8"]);
// появление в наличии (менеджер = id 99)
calls.length = 0;
const mgr = await buildInitData({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: "A", user: JSON.stringify({ id: 99 }) }, token);
r = await worker.fetch(new Request("https://x/api/admin/products/update", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ initData: mgr, id: pid, stock_status: "in_stock" }) }), env);
t("сохранение товара успешно", r.status === 200 && (await r.json()).ok);
const sent = calls.filter((c) => c.url.includes("api.telegram.org"));
t("клиенту 7 отправлено, текст экранирован", sent.some((c) => c.body.chat_id === 7 && c.body.text.includes("Руль &lt;X&gt;")));
t("клиент 7 помечен done, клиент 8 остался new", leadsDb.find((l) => l.telegram_user_id === 7 && l.kind === "notify").status === "done" && leadsDb.find((l) => l.telegram_user_id === 8).status !== "done");
t("менеджер получил сводку с неотправленным контактом", sent.some((c) => c.body.chat_id === "99" && c.body.text.includes("+375291112233")));
// сбой Telegram целиком не ломает сохранение
tgFail = new Set(["7", "8", "99"]);
r = await worker.fetch(new Request("https://x/api/admin/products/update", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ initData: mgr, id: pid, stock_status: "in_stock" }) }), env);
t("сбой Telegram не ломает ответ", r.status === 200);
process.exit(res.every(Boolean) ? 0 : 1);
