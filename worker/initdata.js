// Проверка Telegram initData на сервере (Web Crypto, работает в Cloudflare Workers).
// Алгоритм из документации Telegram: secret = HMAC_SHA256(key="WebAppData", data=bot_token)... см. ниже.

const enc = new TextEncoder();

async function hmac(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, dataBytes));
}

function toHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Возвращает { user, authDate } или null, если подпись неверна или данные устарели.
export async function verifyInitData(initData, botToken, { maxAgeSec = 86400, nowMs = Date.now() } = {}) {
  if (!initData || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  // secret_key = HMAC_SHA256(key = "WebAppData", message = bot_token)
  const secretKey = await hmac(enc.encode("WebAppData"), enc.encode(botToken));
  const expected = toHex(await hmac(secretKey, enc.encode(dataCheckString)));
  if (!safeEqual(expected, hash)) return null;

  const authDate = Number(params.get("auth_date"));
  if (!authDate || nowMs / 1000 - authDate > maxAgeSec) return null;

  let user = null;
  try {
    user = params.get("user") ? JSON.parse(params.get("user")) : null;
  } catch {
    return null;
  }
  return { user, authDate };
}

// Для тестов: собрать корректный initData с заданным токеном.
export async function buildInitData(fields, botToken) {
  const params = new URLSearchParams(fields);
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secretKey = await hmac(enc.encode("WebAppData"), enc.encode(botToken));
  params.set("hash", toHex(await hmac(secretKey, enc.encode(dataCheckString))));
  return params.toString();
}
