// Единая точка доступа к данным. Экраны обращаются ТОЛЬКО сюда.
// Чтение идёт из Supabase через REST API с публичным ключом; защиту обеспечивают правила RLS.
// Записи из клиента не выполняются вообще: заявки и избранное — через серверные функции (этап 3).

import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "../core/config.js";

async function select(table, query) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throw new Error(`Supabase ${table}: HTTP ${response.status}`);
  }
  return response.json();
}

// Категории каталога, видимые покупателю, в заданном порядке.
export async function getCategories() {
  return select(
    "categories",
    "select=id,slug,title,note,sort_order&is_active=eq.true&order=sort_order.asc"
  );
}
