-- Ориентировочный срок поставки для товаров «Под заказ», в неделях. Пусто — срок не указан и не показывается.
alter table public.products
  add column if not exists lead_time_weeks integer
  check (lead_time_weeks is null or lead_time_weeks between 1 and 52);
