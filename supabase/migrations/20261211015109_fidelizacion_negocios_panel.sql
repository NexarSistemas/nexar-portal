begin;

create index fidelizacion_operations_confirmadas_tenant_fecha_idx
  on public.fidelizacion_operations (tenant_id, confirmed_at)
  where estado = 'confirmed';

create function app_private.fidelizacion_resumen_admin()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := app_private.fidelizacion_tenant_admin();
  v_zona constant text := 'America/Argentina/Buenos_Aires';
  v_hasta timestamptz := pg_catalog.now();
  v_desde timestamptz := (((v_hasta at time zone v_zona)::date - 29)::timestamp at time zone v_zona);
begin
  return (
    with confirmadas as materialized (
      select o.id, o.account_id, o.tipo, o.reward_id, o.reward_nombre, o.confirmed_at
      from public.fidelizacion_operations o
      where o.tenant_id = v_tenant and o.estado = 'confirmed'
        and o.confirmed_at >= v_desde and o.confirmed_at <= v_hasta
    ),
    actividad as (
      select count(distinct (confirmed_at at time zone v_zona)::date) as dias
      from confirmadas
      group by account_id
    ),
    canjes as (
      select reward_id, count(*) as cantidad
      from confirmadas where tipo = 'redeem'
      group by reward_id
    ),
    puestos as (
      select *, dense_rank() over (order by cantidad desc) as puesto
      from canjes
    ),
    premios as (
      select p.reward_id, coalesce(n.reward_nombre, r.nombre, 'Recompensa') as nombre,
        p.puesto, p.cantidad
      from puestos p
      join public.fidelizacion_rewards r on r.tenant_id = v_tenant and r.id = p.reward_id
      left join lateral (
        select c.reward_nombre
        from confirmadas c
        where c.reward_id = p.reward_id and c.reward_nombre is not null
        order by c.confirmed_at desc, c.id desc
        limit 1
      ) n on true
      where p.puesto <= 3
    )
    select pg_catalog.jsonb_build_object(
      'clientes_activos', (select count(*) from actividad),
      'clientes_recurrentes', (select count(*) from actividad where dias >= 2),
      'canjes_confirmados', coalesce((select sum(cantidad) from canjes), 0),
      'recompensas', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(p) order by p.puesto, p.nombre, p.reward_id)
        from premios p
      ), '[]'::jsonb)
    )
  );
end;
$$;

create function public.fidelizacion_resumen_admin()
returns jsonb
language sql
set search_path = ''
as $$ select app_private.fidelizacion_resumen_admin(); $$;

revoke all on function app_private.fidelizacion_resumen_admin() from public, anon, authenticated;
revoke all on function public.fidelizacion_resumen_admin() from public, anon, authenticated;
grant execute on function app_private.fidelizacion_resumen_admin() to authenticated;
grant execute on function public.fidelizacion_resumen_admin() to authenticated;

-- La función Edge acredita el usuario contra Auth y provee el UUID, nunca el navegador.
create function public.fidelizacion_guardar_identidad_negocios(
  p_usuario uuid, p_tenant uuid, p_nombre text, p_color text, p_logo_url text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nombre text := pg_catalog.regexp_replace(p_nombre, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_staff record;
begin
  if v_nombre is null or char_length(v_nombre) not between 1 and 50
    or v_nombre ~ '[[:cntrl:]]'
    or (p_color is not null and p_color not in ('#183e34', '#234652', '#684a36'))
    or (p_logo_url is not null and p_logo_url !~
      ('^https://[^/]+/storage/v1/object/public/fidelizacion-logos/negocios/' ||
        p_tenant::text || '/[0-9a-f-]{36}\.png$'))
  then
    raise exception using errcode = '22023', message = 'Identidad comercial inválida.';
  end if;

  select s.tenant_id, s.rol into strict v_staff
  from public.fidelizacion_staff s
  join public.fidelizacion_tenants t on t.id = s.tenant_id and t.activo
  where s.user_id = p_usuario and s.activo
  for share of s;

  if p_tenant is distinct from v_staff.tenant_id or v_staff.rol <> 'admin' then
    raise exception using errcode = '42501', message = 'Se requiere acceso de administrador del comercio.';
  end if;

  update public.fidelizacion_tenants
  set nombre = v_nombre, color_primario = coalesce(p_color, color_primario),
    logo_url = coalesce(p_logo_url, logo_url)
  where id = v_staff.tenant_id and activo;
  if not found then
    raise exception using errcode = '42501', message = 'El comercio ya no está habilitado.';
  end if;
exception
  when no_data_found or too_many_rows then
    raise exception using errcode = '42501', message = 'Se requiere un acceso único de administrador habilitado.';
end;
$$;

revoke all on function public.fidelizacion_guardar_identidad_negocios(uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.fidelizacion_guardar_identidad_negocios(uuid, uuid, text, text, text)
  to service_role;

-- Se conserva el bucket público y las rutas anteriores. La función Edge es
-- la única escritora de los logos validados de Negocios.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fidelizacion-logos', 'fidelizacion-logos', true, 1048576, array['image/png'])
on conflict (id) do nothing;

create policy fidelizacion_negocios_logo_insert_restringido on storage.objects
  as restrictive for insert to anon, authenticated
  with check (bucket_id <> 'fidelizacion-logos' or name not like 'negocios/%');
create policy fidelizacion_negocios_logo_update_restringido on storage.objects
  as restrictive for update to anon, authenticated
  using (bucket_id <> 'fidelizacion-logos' or name not like 'negocios/%')
  with check (bucket_id <> 'fidelizacion-logos' or name not like 'negocios/%');
create policy fidelizacion_negocios_logo_delete_restringido on storage.objects
  as restrictive for delete to anon, authenticated
  using (bucket_id <> 'fidelizacion-logos' or name not like 'negocios/%');

commit;
