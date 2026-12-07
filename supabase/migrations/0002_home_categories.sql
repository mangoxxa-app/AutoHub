-- AUTO HUB — миграция 0002: новые категории главной и поле под изображение.
-- Старые категории (масла, фильтры, тормоза, салон) удаляются: на них нет ни одного товара.
-- Поле image_url пустое, пока нет настоящих или AI-изображений; приложение покажет заглушку.

alter table public.categories add column if not exists image_url text;

delete from public.categories
where slug in ('oil', 'filters', 'brakes', 'interior')
  and not exists (select 1 from public.products p where p.category_id = categories.id);

insert into public.categories (slug, title, note, sort_order, is_active) values
  ('steering',    'Рули',              'Спортивные и кожаные рули',          1, true),
  ('bodykit',     'Обвесы',            'Бамперы, спойлеры, пороги',          2, true),
  ('grilles',     'Ноздри и решётки',  'Решётки радиатора и ноздри',         3, true),
  ('optics',      'Оптика',            'Фары, фонари, дневные ходовые огни', 4, true),
  ('accessories', 'Аксессуары',        'Коврики, чехлы, органайзеры',        5, true),
  ('parts',       'Запчасти',          'Подбор по марке и поколению',        6, true)
on conflict (slug) do update set
  title = excluded.title,
  note = excluded.note,
  sort_order = excluded.sort_order,
  is_active = excluded.is_active;
