// Публичные настройки клиента. Здесь ТОЛЬКО публичные значения.
// Секретный ключ Supabase (service role) и токен бота сюда НЕ записываются —
// они хранятся в переменных окружения Cloudflare (этап 3).

export const SUPABASE_URL = "https://ysuxvoltsmxyzynwpylo.supabase.co";

// Publishable-ключ предназначен для браузера. Его защита — правила RLS в базе.
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Ye6Pe41ScNGAmntz0on3qg_AYya90LH";
