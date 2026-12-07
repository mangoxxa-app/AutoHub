-- AUTO HUB — миграция 0001: структура базы и правила доступа.
-- Принципы:
--  * Каталог (категории, марки, товары, фото, курсы) публично читается приложением.
--  * Все записи идут только с сервера (service role), клиент ничего не пишет напрямую.
--  * Заявки, избранное и админы недоступны клиенту вообще — только через серверные функции.

-- ───────────────────────────── Каталог ─────────────────────────────

create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  title       text not null,
  note        text,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.brands (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  sort_order  integer not null default 0
);

create table if not exists public.models (
  id          uuid primary key default gen_random_uuid(),
  brand_id    uuid not null references public.brands(id) on delete cascade,
  name        text not null,
  sort_order  integer not null default 0,
  unique (brand_id, name)
);

create table if not exists public.generations (
  id          uuid primary key default gen_random_uuid(),
  model_id    uuid not null references public.models(id) on delete cascade,
  name        text not null,
  year_from   integer,
  year_to     integer,
  sort_order  integer not null default 0
);

create table if not exists public.products (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid references public.categories(id) on delete set null,
  sku          text unique,
  title        text not null,
  description  text,
  price        numeric(12,2),
  currency     text not null default 'BYN' check (currency in ('BYN','USD','RUB')),
  price_type   text not null default 'on_request' check (price_type in ('fixed','on_request')),
  stock_status text not null default 'on_order' check (stock_status in ('in_stock','on_order')),
  is_visible   boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- фиксированная цена обязана быть задана; «По запросу» — без цены
  constraint price_consistent check (
    (price_type = 'fixed' and price is not null) or
    (price_type = 'on_request')
  )
);

-- Совместимость товара с поколениями автомобилей (many-to-many)
create table if not exists public.product_fitment (
  product_id    uuid not null references public.products(id) on delete cascade,
  generation_id uuid not null references public.generations(id) on delete cascade,
  primary key (product_id, generation_id)
);

create table if not exists public.product_images (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null references public.products(id) on delete cascade,
  storage_path text not null,
  sort_order   integer not null default 0,
  is_main      boolean not null default false
);

-- Курсы: сколько BYN стоит 1 единица валюты. Для BYN всегда 1.
create table if not exists public.currency_rates (
  currency    text primary key check (currency in ('BYN','USD','RUB')),
  rate_to_byn numeric(12,4) not null check (rate_to_byn > 0),
  updated_at  timestamptz not null default now()
);

-- ───────────────────────── Пользователи и заявки ─────────────────────────

create table if not exists public.admins (
  telegram_user_id bigint primary key,
  role             text not null check (role in ('owner','manager')),
  name             text,
  created_at       timestamptz not null default now()
);

create table if not exists public.favorites (
  telegram_user_id bigint not null,
  product_id       uuid not null references public.products(id) on delete cascade,
  created_at       timestamptz not null default now(),
  primary key (telegram_user_id, product_id)
);

create table if not exists public.leads (
  id                       uuid primary key default gen_random_uuid(),
  telegram_user_id         bigint,
  product_id               uuid references public.products(id) on delete set null,
  product_title_snapshot   text,
  contact                  text not null,
  comment                  text,
  status                   text not null default 'new' check (status in ('new','in_progress','done','cancelled')),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

-- Индексы под типичные запросы
create index if not exists products_category_idx     on public.products (category_id);
create index if not exists product_fitment_gen_idx   on public.product_fitment (generation_id);
create index if not exists product_images_prod_idx   on public.product_images (product_id, sort_order);
create index if not exists models_brand_idx          on public.models (brand_id);
create index if not exists generations_model_idx     on public.generations (model_id);
create index if not exists leads_status_created_idx  on public.leads (status, created_at desc);
create index if not exists favorites_user_idx        on public.favorites (telegram_user_id);

-- ───────────────────────────── Безопасность (RLS) ─────────────────────────────

alter table public.categories      enable row level security;
alter table public.brands          enable row level security;
alter table public.models          enable row level security;
alter table public.generations     enable row level security;
alter table public.products        enable row level security;
alter table public.product_fitment enable row level security;
alter table public.product_images  enable row level security;
alter table public.currency_rates  enable row level security;
alter table public.admins          enable row level security;
alter table public.favorites       enable row level security;
alter table public.leads           enable row level security;

-- Публичное чтение каталога. Записи для клиента нет ни в одной таблице.
create policy "catalog_read_categories" on public.categories
  for select using (is_active);

create policy "catalog_read_brands" on public.brands
  for select using (true);

create policy "catalog_read_models" on public.models
  for select using (true);

create policy "catalog_read_generations" on public.generations
  for select using (true);

create policy "catalog_read_products" on public.products
  for select using (is_visible);

create policy "catalog_read_fitment" on public.product_fitment
  for select using (
    exists (select 1 from public.products p where p.id = product_id and p.is_visible)
  );

create policy "catalog_read_images" on public.product_images
  for select using (
    exists (select 1 from public.products p where p.id = product_id and p.is_visible)
  );

create policy "catalog_read_rates" on public.currency_rates
  for select using (true);

-- admins, favorites, leads: политик нет → клиент не видит их вообще.
-- Доступ к ним есть только у серверных функций (service role).

-- Двойная защита: Supabase по умолчанию выдаёт клиентским ролям широкие права.
-- Явно отбираем всё лишнее, чтобы безопасность не зависела от настроек по умолчанию.
revoke all on public.admins, public.favorites, public.leads from anon, authenticated;
revoke insert, update, delete, truncate on
  public.categories, public.brands, public.models, public.generations,
  public.products, public.product_fitment, public.product_images, public.currency_rates
  from anon, authenticated;
grant select on
  public.categories, public.brands, public.models, public.generations,
  public.products, public.product_fitment, public.product_images, public.currency_rates
  to anon, authenticated;

-- ───────────────────────────── Фото товаров ─────────────────────────────

insert into storage.buckets (id, name, public)
values ('product-photos', 'product-photos', true)
on conflict (id) do nothing;

-- Фото читаются публично. Загрузка и удаление — только сервером.
create policy "product_photos_public_read" on storage.objects
  for select using (bucket_id = 'product-photos');

-- ───────────────────────────── Стартовые данные ─────────────────────────────

insert into public.categories (slug, title, note, sort_order) values
  ('oil',      'Масла и жидкости', 'Моторные, трансмиссионные', 1),
  ('filters',  'Фильтры',          'Масляные, воздушные, салонные', 2),
  ('brakes',   'Тормоза',          'Колодки, диски', 3),
  ('interior', 'Салон',            'Чехлы, коврики, руль', 4)
on conflict (slug) do nothing;

insert into public.currency_rates (currency, rate_to_byn) values
  ('BYN', 1)
on conflict (currency) do nothing;
