begin;

-- El panel envía un tenant explícito. El contrato anterior sigue exigiendo una sola membresía cuando no recibía tenant.

create function app_private.fidelizacion_exigir_staff(p_tenant_id uuid)
returns uuid
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception using errcode = '28000', message = 'Se requiere una sesion autenticada.';
  end if;
  if not app_private.fidelizacion_es_staff(p_tenant_id, array['admin', 'operador']) then
    raise exception using errcode = '42501', message = 'Sucursal no disponible para el staff autenticado.';
  end if;
  return p_tenant_id;
end;
$$;

create function app_private.fidelizacion_staff_unico()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  if auth.uid() is null then
    raise exception using errcode = '28000', message = 'Se requiere una sesion autenticada.';
  end if;
  select s.tenant_id into strict v_tenant
  from public.fidelizacion_staff s
  join public.fidelizacion_tenants t on t.id = s.tenant_id and t.activo
  where s.user_id = (select auth.uid()) and s.activo;
  return v_tenant;
exception
  when no_data_found or too_many_rows then
    raise exception using errcode = '42501', message = 'No existe un acceso unico de staff habilitado.';
end;
$$;

create function app_private.fidelizacion_tenant_admin(p_tenant_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1
  from public.fidelizacion_staff s
  join public.fidelizacion_tenants t on t.id = s.tenant_id and t.activo
  where s.tenant_id = p_tenant_id and s.user_id = (select auth.uid()) and s.activo and s.rol = 'admin'
  for share of s, t;
  if not found then
    raise exception using errcode = '42501', message = 'Se requiere acceso de administrador de la sucursal.';
  end if;
  return p_tenant_id;
end;
$$;

revoke all on function app_private.fidelizacion_exigir_staff(uuid), app_private.fidelizacion_staff_unico(),
  app_private.fidelizacion_tenant_admin(uuid) from public, anon, authenticated;

create function app_private.fidelizacion_listar_clientes_staff(p_tenant_id uuid, p_busqueda text, p_limite integer, p_offset integer, p_account_id uuid)
returns table (account_id uuid, cliente_email text, saldo numeric)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tenant uuid := app_private.fidelizacion_exigir_staff(p_tenant_id);
  v_busqueda text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_busqueda, '')));
begin
  if p_limite is null or p_limite < 1 or p_limite > 50 or p_offset is null or p_offset < 0 or p_offset > 100000 or pg_catalog.length(v_busqueda) > 254 then
    raise exception using errcode = '22023', message = 'Parametros de paginacion o busqueda invalidos.';
  end if;
  return query
  select a.id, pg_catalog.btrim(u.email),
    coalesce((select pg_catalog.sum(m.puntos) from public.fidelizacion_point_movements m
      where m.tenant_id = a.tenant_id and m.account_id = a.id), 0::numeric)
  from public.fidelizacion_accounts a
  join auth.users u on u.id = a.user_id
  where a.tenant_id = v_tenant and a.activo
    and (p_account_id is null or a.id = p_account_id)
    and (v_busqueda = '' or pg_catalog.strpos(pg_catalog.lower(u.email), v_busqueda) > 0)
  order by pg_catalog.lower(u.email) nulls last, a.id
  limit p_limite offset p_offset;
end;
$$;

create or replace function app_private.fidelizacion_listar_clientes_staff(p_busqueda text, p_limite integer, p_offset integer, p_account_id uuid default null)
returns table (account_id uuid, cliente_email text, saldo numeric)
language sql stable security definer set search_path = ''
as $$
  select * from app_private.fidelizacion_listar_clientes_staff(app_private.fidelizacion_staff_unico(), p_busqueda, p_limite, p_offset, p_account_id);
$$;

create function public.fidelizacion_listar_clientes_staff(p_tenant_id uuid, p_busqueda text, p_limite integer, p_offset integer, p_account_id uuid)
returns table (account_id uuid, cliente_email text, saldo numeric)
language sql stable security invoker set search_path = ''
as $$
  select * from app_private.fidelizacion_listar_clientes_staff(p_tenant_id, p_busqueda, p_limite, p_offset, p_account_id);
$$;

create function app_private.fidelizacion_listar_check_in_staff(p_tenant_id uuid)
returns table (account_id uuid, created_at timestamptz, expires_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tenant uuid := app_private.fidelizacion_exigir_staff(p_tenant_id);
begin
  return query
  select distinct on (i.account_id) i.account_id, i.consumed_at, i.consumed_at + interval '5 minutes'
  from app_private.fidelizacion_check_in_intentos i
  join public.fidelizacion_accounts a on a.id = i.account_id and a.tenant_id = i.tenant_id and a.activo
  where i.tenant_id = v_tenant and i.consumed_at > pg_catalog.statement_timestamp() - interval '5 minutes'
  order by i.account_id, i.consumed_at desc;
end;
$$;

create or replace function app_private.fidelizacion_listar_check_in_staff()
returns table (account_id uuid, created_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select * from app_private.fidelizacion_listar_check_in_staff(app_private.fidelizacion_staff_unico());
$$;

create function public.fidelizacion_listar_check_in_staff(p_tenant_id uuid)
returns table (account_id uuid, created_at timestamptz, expires_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select * from app_private.fidelizacion_listar_check_in_staff(p_tenant_id);
$$;

create function app_private.fidelizacion_listar_recompensas_admin(p_tenant_id uuid)
returns table (id uuid, nombre text, descripcion text, puntos_requeridos text, activa boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := app_private.fidelizacion_tenant_admin(p_tenant_id);
begin
  return query
  select r.id, r.nombre, r.descripcion, r.puntos_requeridos::text, r.activa
  from public.fidelizacion_rewards r
  where r.tenant_id = v_tenant_id
  order by r.activa desc, r.nombre, r.id;
end;
$$;

create or replace function app_private.fidelizacion_listar_recompensas_admin()
returns table (id uuid, nombre text, descripcion text, puntos_requeridos text, activa boolean)
language sql security definer set search_path = ''
as $$
  select * from app_private.fidelizacion_listar_recompensas_admin(app_private.fidelizacion_tenant_admin());
$$;

create function public.fidelizacion_listar_recompensas_admin(p_tenant_id uuid)
returns table (id uuid, nombre text, descripcion text, puntos_requeridos text, activa boolean)
language sql security invoker set search_path = ''
as $$
  select * from app_private.fidelizacion_listar_recompensas_admin(p_tenant_id);
$$;

create function app_private.fidelizacion_guardar_recompensa_admin(p_tenant_id uuid, p_reward_id uuid, p_nombre text, p_descripcion text, p_puntos bigint)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := app_private.fidelizacion_tenant_admin(p_tenant_id);
  v_nombre text := pg_catalog.regexp_replace(p_nombre, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_descripcion text := nullif(pg_catalog.btrim(p_descripcion), '');
  v_reward_id uuid;
begin
  if v_nombre is null or v_nombre = '' or p_puntos is null or p_puntos <= 0 then
    raise exception using errcode = '22023', message = 'Ingresá un nombre y puntos positivos.';
  end if;

  if p_reward_id is null then
    insert into public.fidelizacion_rewards (tenant_id, nombre, descripcion, puntos_requeridos)
    values (v_tenant_id, v_nombre, v_descripcion, p_puntos)
    returning id into v_reward_id;
  else
    update public.fidelizacion_rewards r
    set nombre = v_nombre, descripcion = v_descripcion, puntos_requeridos = p_puntos
    where r.id = p_reward_id and r.tenant_id = v_tenant_id
    returning r.id into v_reward_id;
  end if;

  if v_reward_id is null then
    raise exception using errcode = '42501', message = 'Recompensa no disponible para este comercio.';
  end if;
  return v_reward_id;
end;
$$;

create or replace function app_private.fidelizacion_guardar_recompensa_admin(p_reward_id uuid, p_nombre text, p_descripcion text, p_puntos bigint)
returns uuid
language sql security definer set search_path = ''
as $$
  select app_private.fidelizacion_guardar_recompensa_admin(app_private.fidelizacion_tenant_admin(), p_reward_id, p_nombre, p_descripcion, p_puntos);
$$;

create function public.fidelizacion_guardar_recompensa_admin(p_tenant_id uuid, p_reward_id uuid, p_nombre text, p_descripcion text, p_puntos bigint)
returns uuid
language sql security invoker set search_path = ''
as $$
  select app_private.fidelizacion_guardar_recompensa_admin(p_tenant_id, p_reward_id, p_nombre, p_descripcion, p_puntos);
$$;

create function app_private.fidelizacion_cambiar_estado_recompensa_admin(p_tenant_id uuid, p_reward_id uuid, p_activa boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := app_private.fidelizacion_tenant_admin(p_tenant_id);
  v_reward_id uuid;
begin
  if p_reward_id is null or p_activa is null then
    raise exception using errcode = '22023', message = 'La recompensa y su estado son obligatorios.';
  end if;

  update public.fidelizacion_rewards r
  set activa = p_activa
  where r.id = p_reward_id and r.tenant_id = v_tenant_id
  returning r.id into v_reward_id;

  if v_reward_id is null then
    raise exception using errcode = '42501', message = 'Recompensa no disponible para este comercio.';
  end if;
  return v_reward_id;
end;
$$;

create or replace function app_private.fidelizacion_cambiar_estado_recompensa_admin(p_reward_id uuid, p_activa boolean)
returns uuid
language sql security definer set search_path = ''
as $$
  select app_private.fidelizacion_cambiar_estado_recompensa_admin(app_private.fidelizacion_tenant_admin(), p_reward_id, p_activa);
$$;

create function public.fidelizacion_cambiar_estado_recompensa_admin(p_tenant_id uuid, p_reward_id uuid, p_activa boolean)
returns uuid
language sql security invoker set search_path = ''
as $$
  select app_private.fidelizacion_cambiar_estado_recompensa_admin(p_tenant_id, p_reward_id, p_activa);
$$;

create function app_private.fidelizacion_resumen_admin(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := app_private.fidelizacion_tenant_admin(p_tenant_id);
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

create or replace function app_private.fidelizacion_resumen_admin()
returns jsonb
language sql security definer set search_path = ''
as $$
  select app_private.fidelizacion_resumen_admin(app_private.fidelizacion_tenant_admin());
$$;

create function public.fidelizacion_resumen_admin(p_tenant_id uuid)
returns jsonb
language sql security invoker set search_path = ''
as $$
  select app_private.fidelizacion_resumen_admin(p_tenant_id);
$$;

-- Las escrituras de mostrador conservan el flujo transaccional existente y comprueban el recurso seleccionado.

create function app_private.fidelizacion_exigir_canje_staff(p_tenant_id uuid, p_operation_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform app_private.fidelizacion_exigir_staff(p_tenant_id);
  if not exists (
    select 1 from public.fidelizacion_operations o
    where o.tenant_id = p_tenant_id and o.id = p_operation_id and o.tipo = 'redeem'
  ) then
    raise exception using errcode = '42501', message = 'Canje no disponible para esta sucursal.';
  end if;
end;
$$;

revoke all on function app_private.fidelizacion_exigir_canje_staff(uuid, uuid) from public, anon, authenticated;

create function app_private.fidelizacion_crear_earn(p_tenant_id uuid, p_account_id uuid, p_puntos bigint, p_idempotency_key text, p_expires_at timestamptz)
returns table (operation_id uuid, puntos bigint, estado text, expires_at timestamptz, created_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
begin
  perform app_private.fidelizacion_exigir_staff(p_tenant_id);
  if not exists (
    select 1 from public.fidelizacion_accounts a
    where a.tenant_id = p_tenant_id and a.id = p_account_id and a.activo
  ) then
    raise exception using errcode = '42501', message = 'Cuenta no disponible para esta sucursal.';
  end if;
  return query select * from app_private.fidelizacion_crear_earn(p_account_id, p_puntos, p_idempotency_key, p_expires_at);
end;
$$;

create function public.fidelizacion_crear_earn(p_tenant_id uuid, p_account_id uuid, p_puntos bigint, p_idempotency_key text, p_expires_at timestamptz)
returns table (operation_id uuid, puntos bigint, estado text, expires_at timestamptz, created_at timestamptz)
language sql security invoker set search_path = ''
as $$
  select * from app_private.fidelizacion_crear_earn(p_tenant_id, p_account_id, p_puntos, p_idempotency_key, p_expires_at);
$$;

create function app_private.fidelizacion_confirmar_redeem(p_tenant_id uuid, p_operation_id uuid)
returns table (operation_id uuid, redemption_id uuid, puntos bigint, estado text, confirmed_at timestamptz, saldo numeric)
language plpgsql security definer set search_path = ''
as $$
begin
  perform app_private.fidelizacion_exigir_canje_staff(p_tenant_id, p_operation_id);
  return query select * from app_private.fidelizacion_confirmar_redeem(p_operation_id);
end;
$$;

create function public.fidelizacion_confirmar_redeem(p_tenant_id uuid, p_operation_id uuid)
returns table (operation_id uuid, redemption_id uuid, puntos bigint, estado text, confirmed_at timestamptz, saldo numeric)
language sql security invoker set search_path = ''
as $$
  select * from app_private.fidelizacion_confirmar_redeem(p_tenant_id, p_operation_id);
$$;

create function app_private.fidelizacion_cancelar_redeem(p_tenant_id uuid, p_operation_id uuid)
returns table (operation_id uuid, estado text)
language plpgsql security definer set search_path = ''
as $$
begin
  perform app_private.fidelizacion_exigir_canje_staff(p_tenant_id, p_operation_id);
  if not exists (
    select 1 from public.fidelizacion_operations o
    where o.tenant_id = p_tenant_id and o.id = p_operation_id and o.estado = 'pending_staff'
  ) then
    raise exception using errcode = '55000', message = 'El canje no está pendiente de confirmación del staff.';
  end if;
  return query select * from app_private.fidelizacion_cancelar_redeem(p_operation_id);
end;
$$;

create function public.fidelizacion_cancelar_redeem(p_tenant_id uuid, p_operation_id uuid)
returns table (operation_id uuid, estado text)
language sql security invoker set search_path = ''
as $$
  select * from app_private.fidelizacion_cancelar_redeem(p_tenant_id, p_operation_id);
$$;

-- La RPC de identidad conserva su firma y su permiso exclusivo para service_role.

create or replace function public.fidelizacion_guardar_identidad_negocios(
  p_usuario uuid, p_tenant uuid, p_nombre text, p_color text, p_logo_url text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nombre text := pg_catalog.regexp_replace(p_nombre, '^[[:space:]]+|[[:space:]]+$', '', 'g');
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

  perform 1
  from public.fidelizacion_staff s
  join public.fidelizacion_tenants t on t.id = s.tenant_id and t.activo
  where s.tenant_id = p_tenant and s.user_id = p_usuario and s.activo and s.rol = 'admin'
  for share of s;
  if not found then
    raise exception using errcode = '42501', message = 'Se requiere acceso de administrador de la sucursal.';
  end if;

  update public.fidelizacion_tenants
  set nombre = v_nombre, color_primario = coalesce(p_color, color_primario),
    logo_url = coalesce(p_logo_url, logo_url)
  where id = p_tenant and activo;
  if not found then
    raise exception using errcode = '42501', message = 'El comercio ya no está habilitado.';
  end if;
end;
$$;

revoke all on function
  app_private.fidelizacion_listar_clientes_staff(uuid, text, integer, integer, uuid),
  public.fidelizacion_listar_clientes_staff(uuid, text, integer, integer, uuid),
  app_private.fidelizacion_listar_check_in_staff(uuid),
  public.fidelizacion_listar_check_in_staff(uuid),
  app_private.fidelizacion_listar_recompensas_admin(uuid),
  public.fidelizacion_listar_recompensas_admin(uuid),
  app_private.fidelizacion_guardar_recompensa_admin(uuid, uuid, text, text, bigint),
  public.fidelizacion_guardar_recompensa_admin(uuid, uuid, text, text, bigint),
  app_private.fidelizacion_cambiar_estado_recompensa_admin(uuid, uuid, boolean),
  public.fidelizacion_cambiar_estado_recompensa_admin(uuid, uuid, boolean),
  app_private.fidelizacion_resumen_admin(uuid),
  public.fidelizacion_resumen_admin(uuid),
  app_private.fidelizacion_crear_earn(uuid, uuid, bigint, text, timestamptz),
  public.fidelizacion_crear_earn(uuid, uuid, bigint, text, timestamptz),
  app_private.fidelizacion_confirmar_redeem(uuid, uuid),
  public.fidelizacion_confirmar_redeem(uuid, uuid),
  app_private.fidelizacion_cancelar_redeem(uuid, uuid),
  public.fidelizacion_cancelar_redeem(uuid, uuid)
from public, anon, authenticated;

grant execute on function
  app_private.fidelizacion_listar_clientes_staff(uuid, text, integer, integer, uuid),
  public.fidelizacion_listar_clientes_staff(uuid, text, integer, integer, uuid),
  app_private.fidelizacion_listar_check_in_staff(uuid),
  public.fidelizacion_listar_check_in_staff(uuid),
  app_private.fidelizacion_listar_recompensas_admin(uuid),
  public.fidelizacion_listar_recompensas_admin(uuid),
  app_private.fidelizacion_guardar_recompensa_admin(uuid, uuid, text, text, bigint),
  public.fidelizacion_guardar_recompensa_admin(uuid, uuid, text, text, bigint),
  app_private.fidelizacion_cambiar_estado_recompensa_admin(uuid, uuid, boolean),
  public.fidelizacion_cambiar_estado_recompensa_admin(uuid, uuid, boolean),
  app_private.fidelizacion_resumen_admin(uuid),
  public.fidelizacion_resumen_admin(uuid),
  app_private.fidelizacion_crear_earn(uuid, uuid, bigint, text, timestamptz),
  public.fidelizacion_crear_earn(uuid, uuid, bigint, text, timestamptz),
  app_private.fidelizacion_confirmar_redeem(uuid, uuid),
  public.fidelizacion_confirmar_redeem(uuid, uuid),
  app_private.fidelizacion_cancelar_redeem(uuid, uuid),
  public.fidelizacion_cancelar_redeem(uuid, uuid)
to authenticated;

commit;
