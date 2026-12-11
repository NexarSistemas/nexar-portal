begin;

-- El catálogo conserva su contrato para clientes, incluso si también son staff.
alter policy fidelizacion_rewards_select_cliente_o_staff
on public.fidelizacion_rewards
using (activa and (select app_private.fidelizacion_es_cliente(tenant_id, null)));

-- La búsqueda de cuentas y el saldo del staff se resuelven con los RPC existentes.
alter policy fidelizacion_accounts_select_propia_o_staff
on public.fidelizacion_accounts
using ((select app_private.fidelizacion_es_cliente(tenant_id, id)));

alter policy fidelizacion_staff_select_propia_o_admin
on public.fidelizacion_staff
using (
  user_id = (select auth.uid())
  and (select app_private.fidelizacion_es_staff(tenant_id, array['admin', 'operador']))
);

-- Campos de identificación, presentación y QR usados por Portal y Android.
revoke select on public.fidelizacion_tenants from public, anon, authenticated;
grant select (id, nombre, activo, logo_url, color_primario, public_qr_code)
on public.fidelizacion_tenants to authenticated;

alter policy fidelizacion_operations_select_propia_o_staff
on public.fidelizacion_operations
using (
  (select app_private.fidelizacion_es_cliente(tenant_id, account_id))
  or (
    estado in ('pending_customer', 'pending_staff')
    and (select app_private.fidelizacion_es_staff(tenant_id, array['admin', 'operador']))
  )
);

alter policy fidelizacion_point_movements_select_propio_o_staff
on public.fidelizacion_point_movements
using ((select app_private.fidelizacion_es_cliente(tenant_id, account_id)));

alter policy fidelizacion_redemptions_select_propia_o_staff
on public.fidelizacion_redemptions
using ((select app_private.fidelizacion_es_cliente(tenant_id, account_id)));

revoke insert, update, delete, truncate on public.fidelizacion_rewards
  from public, anon, authenticated;

alter table public.fidelizacion_operations add column reward_nombre text
  check (reward_nombre is null or (tipo = 'redeem' and pg_catalog.btrim(reward_nombre) <> ''));

comment on column public.fidelizacion_operations.reward_nombre is
  'Nombre de la recompensa al reservar. NULL indica que no se registró el nombre de esa operación.';

-- PostgREST usa puntos_movimiento en la relación compuesta con el libro mayor.
revoke select on public.fidelizacion_operations from public, anon, authenticated;
grant select (id, tenant_id, account_id, tipo, puntos, puntos_movimiento, reward_id, estado,
  expires_at, created_at, confirmed_at, reward_nombre)
on public.fidelizacion_operations to authenticated;

-- Sin selector de comercio. Una segunda membresía activa hace ambiguo el acceso,
-- incluso si solo una tiene rol de administrador.
create function app_private.fidelizacion_tenant_admin()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_rol text;
begin
  select s.tenant_id, s.rol into strict v_tenant_id, v_rol
  from public.fidelizacion_staff s
  join public.fidelizacion_tenants t on t.id = s.tenant_id and t.activo
  where s.user_id = (select auth.uid()) and s.activo
  for share of s, t;

  if v_rol <> 'admin' then
    raise exception using errcode = '42501', message = 'Se requiere acceso de administrador del comercio.';
  end if;
  return v_tenant_id;
exception
  when no_data_found or too_many_rows then
    raise exception using errcode = '42501', message = 'Se requiere un acceso único de administrador habilitado.';
end;
$$;

-- El panel recibe puntos como texto para conservar la precisión de bigint.
create function app_private.fidelizacion_listar_recompensas_admin()
returns table (id uuid, nombre text, descripcion text, puntos_requeridos text, activa boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := app_private.fidelizacion_tenant_admin();
begin
  return query
  select r.id, r.nombre, r.descripcion, r.puntos_requeridos::text, r.activa
  from public.fidelizacion_rewards r
  where r.tenant_id = v_tenant_id
  order by r.activa desc, r.nombre, r.id;
end;
$$;

create function app_private.fidelizacion_guardar_recompensa_admin(
  p_reward_id uuid, p_nombre text, p_descripcion text, p_puntos bigint
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := app_private.fidelizacion_tenant_admin();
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

create function app_private.fidelizacion_cambiar_estado_recompensa_admin(p_reward_id uuid, p_activa boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := app_private.fidelizacion_tenant_admin();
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

create function public.fidelizacion_listar_recompensas_admin()
returns table (id uuid, nombre text, descripcion text, puntos_requeridos text, activa boolean)
language sql
security invoker
set search_path = ''
as $$ select * from app_private.fidelizacion_listar_recompensas_admin(); $$;

create function public.fidelizacion_guardar_recompensa_admin(
  p_reward_id uuid, p_nombre text, p_descripcion text, p_puntos bigint
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select app_private.fidelizacion_guardar_recompensa_admin(p_reward_id, p_nombre, p_descripcion, p_puntos);
$$;

create function public.fidelizacion_cambiar_estado_recompensa_admin(p_reward_id uuid, p_activa boolean)
returns uuid
language sql
security invoker
set search_path = ''
as $$ select app_private.fidelizacion_cambiar_estado_recompensa_admin(p_reward_id, p_activa); $$;

revoke all on function app_private.fidelizacion_tenant_admin() from public, anon, authenticated;

revoke all on function
  app_private.fidelizacion_listar_recompensas_admin(),
  app_private.fidelizacion_guardar_recompensa_admin(uuid, text, text, bigint),
  app_private.fidelizacion_cambiar_estado_recompensa_admin(uuid, boolean),
  public.fidelizacion_listar_recompensas_admin(),
  public.fidelizacion_guardar_recompensa_admin(uuid, text, text, bigint),
  public.fidelizacion_cambiar_estado_recompensa_admin(uuid, boolean)
from public, anon, authenticated;

grant execute on function
  app_private.fidelizacion_listar_recompensas_admin(),
  app_private.fidelizacion_guardar_recompensa_admin(uuid, text, text, bigint),
  app_private.fidelizacion_cambiar_estado_recompensa_admin(uuid, boolean),
  public.fidelizacion_listar_recompensas_admin(),
  public.fidelizacion_guardar_recompensa_admin(uuid, text, text, bigint),
  public.fidelizacion_cambiar_estado_recompensa_admin(uuid, boolean)
to authenticated;

-- Se conserva la firma de la reserva y su devolución idempotente.
create or replace function app_private.fidelizacion_crear_redeem(
  p_reward_id uuid,
  p_idempotency_key text,
  p_expires_at timestamptz default null
)
returns table (
  operation_id uuid,
  puntos bigint,
  estado text,
  expires_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_idempotency_key text := pg_catalog.btrim(p_idempotency_key);
  v_expires_at timestamptz := coalesce(
    p_expires_at,
    pg_catalog.now() + interval '15 minutes'
  );
  v_tenant_id uuid;
  v_account_id uuid;
  v_puntos bigint;
  v_reward_nombre text;
  v_saldo_confirmado numeric;
  v_puntos_reservados numeric;
  v_operacion public.fidelizacion_operations%rowtype;
begin
  if v_user_id is null then
    raise exception using errcode = '28000', message = 'Se requiere una sesion autenticada.';
  end if;

  if p_reward_id is null or v_idempotency_key is null or v_idempotency_key = '' then
    raise exception using errcode = '22023', message = 'Recompensa e idempotency_key validos son obligatorios.';
  end if;

  if v_expires_at <= pg_catalog.now() then
    raise exception using errcode = '22023', message = 'La expiracion debe ser futura.';
  end if;

  select r.tenant_id into v_tenant_id
  from public.fidelizacion_rewards r
  join public.fidelizacion_tenants t on t.id = r.tenant_id and t.activo
  where r.id = p_reward_id
  for share of r, t;

  if v_tenant_id is null then
    raise exception using
      errcode = '42501', message = 'La recompensa no esta activa para el cliente autenticado.';
  end if;

  select a.id into v_account_id
  from public.fidelizacion_accounts a
  where a.tenant_id = v_tenant_id and a.user_id = v_user_id and a.activo
  for update;

  if v_account_id is null then
    raise exception using
      errcode = '42501', message = 'No existe una cuenta activa para el cliente autenticado.';
  end if;

  select o.* into v_operacion
  from public.fidelizacion_operations o
  where o.tenant_id = v_tenant_id and o.idempotency_key = v_idempotency_key;
  if v_operacion.id is not null then
    if v_operacion.account_id <> v_account_id
      or v_operacion.tipo <> 'redeem'
      or v_operacion.reward_id <> p_reward_id
      or (p_expires_at is not null and v_operacion.expires_at is distinct from p_expires_at)
    then
      raise exception using errcode = '23505', message = 'El idempotency_key ya fue usado con otros datos.';
    end if;
    return query select v_operacion.id, v_operacion.puntos, v_operacion.estado,
      v_operacion.expires_at, v_operacion.created_at;
    return;
  end if;

  select r.puntos_requeridos, r.nombre into v_puntos, v_reward_nombre
  from public.fidelizacion_rewards r
  where r.id = p_reward_id and r.tenant_id = v_tenant_id and r.activa
  for share;
  if v_puntos is null then
    raise exception using
      errcode = '42501', message = 'La recompensa no esta activa para crear un canje.';
  end if;

  select coalesce(sum(m.puntos), 0) into v_saldo_confirmado
  from public.fidelizacion_point_movements m
  where m.tenant_id = v_tenant_id and m.account_id = v_account_id;

  select coalesce(sum(o.puntos), 0) into v_puntos_reservados
  from public.fidelizacion_operations o
  where o.tenant_id = v_tenant_id
    and o.account_id = v_account_id
    and o.tipo = 'redeem'
    and o.estado in ('pending_customer', 'pending_staff')
    and (o.expires_at is null or o.expires_at > pg_catalog.now());

  if v_saldo_confirmado - v_puntos_reservados < v_puntos then
    raise exception using
      errcode = '23514', message = 'Saldo disponible insuficiente para crear el canje.';
  end if;

  insert into public.fidelizacion_operations (
    tenant_id, account_id, tipo, puntos, reward_id, reward_nombre, estado, expires_at, idempotency_key
  ) values (
    v_tenant_id, v_account_id, 'redeem', v_puntos, p_reward_id, v_reward_nombre,
    'pending_customer', v_expires_at, v_idempotency_key
  )
  on conflict on constraint fidelizacion_operations_tenant_idempotency_key_key do nothing
  returning * into v_operacion;

  if v_operacion.id is null then
    select o.* into v_operacion
    from public.fidelizacion_operations o
    where o.tenant_id = v_tenant_id and o.idempotency_key = v_idempotency_key;

    if v_operacion.account_id <> v_account_id
      or v_operacion.tipo <> 'redeem'
      or v_operacion.reward_id <> p_reward_id
      or (p_expires_at is not null and v_operacion.expires_at is distinct from p_expires_at)
    then
      raise exception using errcode = '23505', message = 'El idempotency_key ya fue usado con otros datos.';
    end if;
  end if;

  return query select v_operacion.id, v_operacion.puntos, v_operacion.estado,
    v_operacion.expires_at, v_operacion.created_at;
end;
$$;

commit;
