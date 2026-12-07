-- AUTO HUB — миграция 0003: изображения категорий (векторные иллюстрации из /assets/img).
-- Заменяется на фото, когда они появятся: достаточно обновить поле image_url.

update public.categories set image_url = '/assets/img/steering.svg'   where slug = 'steering';
update public.categories set image_url = '/assets/img/bodykit.svg'    where slug = 'bodykit';
update public.categories set image_url = '/assets/img/grilles.svg'    where slug = 'grilles';
update public.categories set image_url = '/assets/img/optics.svg'     where slug = 'optics';
update public.categories set image_url = '/assets/img/accessories.svg' where slug = 'accessories';
update public.categories set image_url = '/assets/img/parts.svg'      where slug = 'parts';
