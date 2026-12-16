-- Тип заявки: order — заказ товара, notify — «сообщить, когда появится». Существующие заявки остаются заказами.
alter table public.leads
  add column if not exists kind text not null default 'order' check (kind in ('order', 'notify'));
create index if not exists leads_notify_idx on public.leads (product_id) where kind = 'notify' and status = 'new';
