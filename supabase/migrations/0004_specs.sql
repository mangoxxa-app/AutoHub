-- AUTO HUB — миграция 0004: характеристики товаров (кнопки «есть / нет» и текстовые поля).
-- Только добавление: существующие товары и описания не меняются.

-- Определения характеристик для каждой категории. Новая характеристика = новая строка.
create table if not exists public.spec_definitions (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid not null references public.categories(id) on delete cascade,
  key          text not null check (key ~ '^[a-z_]{2,40}$'),
  label        text not null,
  kind         text not null check (kind in ('bool','text')),
  true_label   text,   -- для bool: что показать при «да», например «С подогревом»
  false_label  text,   -- для bool: что показать при «нет», например «Без подогрева»
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  unique (category_id, key)
);

-- Значения характеристик товара. Ключа нет = характеристика не показывается.
alter table public.products add column if not exists specs jsonb not null default '{}'::jsonb;
alter table public.products drop constraint if exists specs_is_object;
alter table public.products add constraint specs_is_object check (jsonb_typeof(specs) = 'object');

alter table public.spec_definitions enable row level security;
drop policy if exists "catalog_read_spec_definitions" on public.spec_definitions;
create policy "catalog_read_spec_definitions" on public.spec_definitions for select using (true);

-- Стартовый набор для рулей
insert into public.spec_definitions (category_id, key, label, kind, true_label, false_label, sort_order)
select c.id, d.key, d.label, d.kind, d.tl, d.fl, d.so
from public.categories c
cross join (values
  ('heating',    'Подогрев',     'bool', 'С подогревом',   'Без подогрева',   10),
  ('vibration',  'Вибрация',     'bool', 'С вибрацией',    'Без вибрации',    20),
  ('paddles',    'Лепестки',     'bool', 'С лепестками',   'Без лепестков',   30),
  ('multimedia', 'Мультимедиа',  'bool', 'С мультимедиа',  'Без мультимедиа', 40),
  ('material',   'Материал',     'text', null,             null,              50),
  ('condition',  'Состояние',    'text', null,             null,              60)
) as d(key, label, kind, tl, fl, so)
where c.slug = 'steering'
on conflict (category_id, key) do nothing;
