-- stocktakeBlast — photos, replacement cost, usage report.
--
--   * products.unit_cost: replacement cost of one unit (owner sets it via
--     set_product_cost). Gives stock value, lost value, what to charge a customer.
--   * unit_photos: photos of a unit (damage evidence, condition on return).
--     Files live in the private Storage bucket "unit-photos" under
--     <org_id>/<unit_id>/<uuid>.jpg; the row is written by add_unit_photo().
--     Photos are never deleted from the app.
--   * usage_report(): loads per product over a period — what earns its place,
--     what never leaves the shelf, and what runs out (every unit loaded that day).
-- No DROP statements.

-- ───────────────────────────── replacement cost ─────────────────────────────

alter table public.products
  add column unit_cost numeric(10, 2) check (unit_cost is null or (unit_cost >= 0 and unit_cost < 1000000));

create function public.set_product_cost(p_product uuid, p_cost numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  select org_id into v_org from public.products where id = p_product;
  if v_org is null or not public.is_member(v_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform public._require_owner(v_org);
  if p_cost is not null and (p_cost < 0 or p_cost >= 1000000) then
    raise exception 'cost must be between 0 and 999999' using errcode = '22023';
  end if;
  update public.products set unit_cost = round(p_cost, 2) where id = p_product;
  return jsonb_build_object('result', 'ok', 'unit_cost', round(p_cost, 2));
end;
$$;
revoke execute on function public.set_product_cost(uuid, numeric) from public, anon;
grant execute on function public.set_product_cost(uuid, numeric) to authenticated;

-- ───────────────────────────── photos ─────────────────────────────

create table public.unit_photos (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null,
  unit_id    uuid not null,
  path       text not null unique,
  note       text check (note is null or length(note) <= 200),
  user_id    uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (unit_id, org_id) references public.units (id, org_id) on delete cascade
);
create index unit_photos_unit_idx on public.unit_photos (unit_id, created_at desc);

alter table public.unit_photos enable row level security;
create policy unit_photos_select on public.unit_photos for select to authenticated
  using (public.is_member(org_id));
revoke all on public.unit_photos from public, anon;
grant select on public.unit_photos to authenticated;

-- "<org>/<unit>/<uuid>.jpg" → org id, or null when the name has another shape.
create function public._photo_org(p_name text) returns uuid
language sql immutable set search_path = public as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    then split_part(p_name, '/', 1)::uuid
  end
$$;
revoke execute on function public._photo_org(text) from public, anon;
grant execute on function public._photo_org(text) to authenticated;

create function public.add_unit_photo(p_unit uuid, p_path text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_unit public.units;
  v_id uuid;
begin
  select * into v_unit from public.units where id = p_unit;
  if not found or not public.is_member(v_unit.org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if public._photo_org(p_path) is distinct from v_unit.org_id
     or split_part(p_path, '/', 2) <> v_unit.id::text then
    raise exception 'photo path must be <org>/<unit>/<uuid>.jpg' using errcode = '22023';
  end if;
  insert into public.unit_photos (org_id, unit_id, path, note, user_id)
  values (v_unit.org_id, v_unit.id, p_path, left(nullif(btrim(p_note), ''), 200), auth.uid())
  on conflict (path) do nothing
  returning id into v_id;
  return jsonb_build_object('result', case when v_id is null then 'already' else 'ok' end, 'id', v_id);
end;
$$;
revoke execute on function public.add_unit_photo(uuid, text, text) from public, anon;
grant execute on function public.add_unit_photo(uuid, text, text) to authenticated;

-- Storage (only where the Supabase storage schema exists; local test DBs skip it).
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present: skipping bucket and policies';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('unit-photos', 'unit-photos', false, 3145728, array['image/jpeg'])
  on conflict (id) do nothing;
  execute $p$
    create policy unit_photos_read on storage.objects for select to authenticated
      using (bucket_id = 'unit-photos' and public.is_member(public._photo_org(name)))
  $p$;
  execute $p$
    create policy unit_photos_write on storage.objects for insert to authenticated
      with check (bucket_id = 'unit-photos' and public.is_member(public._photo_org(name)))
  $p$;
end
$$;

-- ───────────────────────────── usage report ─────────────────────────────

-- Per product, over the last p_days days (in time zone p_tz):
--   loads          applied loads (not undo movements, not loads that were undone)
--   load_days      days with at least one load
--   sold_out_days  days on which every unit it still has (in stock or out) was loaded
--   last_loaded    most recent load ever (not only in the period)
create function public.usage_report(p_org uuid, p_days int default 90, p_tz text default 'Australia/Sydney')
returns table (product_id uuid, loads bigint, load_days bigint, sold_out_days bigint, last_loaded timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare v_tz text := coalesce((select name from pg_timezone_names where name = p_tz), 'Australia/Sydney');
begin
  if not public.is_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_days is null or p_days < 1 or p_days > 3660 then
    raise exception 'days must be between 1 and 3660' using errcode = '22023';
  end if;
  return query
  with loads as (
    select u.product_id, m.unit_id, m.scanned_at, (m.scanned_at at time zone v_tz)::date as day
    from public.movements m
    join public.units u on u.id = m.unit_id
    where m.org_id = p_org and m.direction = 'out' and m.applied and m.corrects_id is null
      and not exists (select 1 from public.movements c where c.corrects_id = m.id and c.applied)
  ),
  period as (
    select * from loads where scanned_at >= now() - make_interval(days => p_days)
  ),
  per_day as (
    select pd.product_id, pd.day, count(distinct pd.unit_id) as n from period pd group by 1, 2
  ),
  units_now as (
    select un.product_id, count(*) as n from public.units un
    where un.org_id = p_org and un.status in ('in_stock', 'out') group by 1
  )
  select p.id,
         (select count(*) from period x where x.product_id = p.id),
         (select count(*) from per_day d where d.product_id = p.id),
         (select count(*) from per_day d join units_now w on w.product_id = d.product_id
           where d.product_id = p.id and d.n >= w.n),
         (select max(l.scanned_at) from loads l where l.product_id = p.id)
  from public.products p
  where p.org_id = p_org;
end;
$$;
revoke execute on function public.usage_report(uuid, int, text) from public, anon;
grant execute on function public.usage_report(uuid, int, text) to authenticated;
