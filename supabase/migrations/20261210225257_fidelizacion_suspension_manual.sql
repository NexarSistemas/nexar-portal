begin;

-- La reserva ya toma FOR SHARE sobre el comercio. Escaneo y confirmación
-- toman el mismo bloqueo antes de bloquear la cuenta o la operación.
create or replace function app_private.fidelizacion_escanear_redeem(
  p_public_qr_code text,
  p_operation_id uuid
)
returns table (operation_id uuid, puntos bigint, estado text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_tenant_id uuid;
  v_account_id uuid;
  v_operacion public.fidelizacion_operations%rowtype;
begin
  if v_user_id is null then
    raise exception using errcode = '28000', message = 'Se requiere una sesion autenticada.';
  end if;

  select t.id into v_tenant_id
  from public.fidelizacion_tenants t
  where t.public_qr_code = p_public_qr_code and t.activo
  for share;

  select a.id into v_account_id
  from public.fidelizacion_accounts a
  where a.tenant_id = v_tenant_id and a.user_id = v_user_id and a.activo
  for update;

  if v_account_id is null then
    raise exception using errcode = '42501', message = 'El QR no corresponde a una cuenta activa del cliente autenticado.';
  end if;

  select o.* into v_operacion
  from public.fidelizacion_operations o
  where o.id = p_operation_id and o.tenant_id = v_tenant_id
    and o.account_id = v_account_id and o.tipo = 'redeem'
  for update;

  if v_operacion.id is null then
    raise exception using errcode = '42501', message = 'La operacion no esta disponible para el cliente autenticado.';
  end if;

  if v_operacion.estado = 'pending_staff' then
    return query select v_operacion.id, v_operacion.puntos, v_operacion.estado, v_operacion.expires_at;
    return;
  end if;

  if v_operacion.estado <> 'pending_customer' then
    raise exception using errcode = '55000', message = 'La operacion no esta pendiente de escaneo del cliente.';
  end if;

  if v_operacion.expires_at is not null and v_operacion.expires_at <= pg_catalog.now() then
    raise exception using errcode = '55000', message = 'La operacion esta expirada.';
  end if;

  update public.fidelizacion_operations o
  set estado = 'pending_staff'
  where o.id = v_operacion.id
  returning o.* into v_operacion;

  return query select v_operacion.id, v_operacion.puntos, v_operacion.estado, v_operacion.expires_at;
end;
$$;

create or replace function app_private.fidelizacion_confirmar_redeem(p_operation_id uuid)
returns table (
  operation_id uuid,
  redemption_id uuid,
  puntos bigint,
  estado text,
  confirmed_at timestamptz,
  saldo numeric
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_operacion public.fidelizacion_operations%rowtype;
  v_redemption_id uuid;
  v_saldo numeric;
begin
  if v_user_id is null then
    raise exception using errcode = '28000', message = 'Se requiere una sesion autenticada.';
  end if;

  select o.* into v_operacion
  from public.fidelizacion_operations o
  where o.id = p_operation_id and o.tipo = 'redeem';

  perform 1
  from public.fidelizacion_tenants t
  join public.fidelizacion_staff s on s.tenant_id = t.id
  where t.id = v_operacion.tenant_id and t.activo
    and s.user_id = v_user_id and s.activo and s.rol in ('admin', 'operador')
  for share of t;
  if not found then
    raise exception using errcode = '42501', message = 'La operacion no esta disponible para el staff autenticado.';
  end if;

  perform 1 from public.fidelizacion_accounts a
  where a.id = v_operacion.account_id and a.tenant_id = v_operacion.tenant_id and a.activo
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'La cuenta no esta activa para confirmar el canje.';
  end if;

  select o.* into v_operacion
  from public.fidelizacion_operations o
  where o.id = p_operation_id and o.tipo = 'redeem'
    and o.tenant_id = v_operacion.tenant_id
    and o.account_id = v_operacion.account_id
  for update;
  if v_operacion.id is null then
    raise exception using errcode = '42501', message = 'La operacion ya no esta disponible para confirmar el canje.';
  end if;

  if v_operacion.estado = 'confirmed' then
    select r.id into v_redemption_id from public.fidelizacion_redemptions r
    where r.operation_id = v_operacion.id and r.tenant_id = v_operacion.tenant_id
      and r.account_id = v_operacion.account_id and r.reward_id = v_operacion.reward_id
      and r.puntos_requeridos = v_operacion.puntos and r.estado = 'confirmed';
    if v_redemption_id is null or not exists (
      select 1 from public.fidelizacion_point_movements m
      where m.operation_id = v_operacion.id and m.tenant_id = v_operacion.tenant_id
        and m.account_id = v_operacion.account_id and m.tipo = 'redeem'
        and m.puntos = v_operacion.puntos_movimiento
    ) then
      raise exception using errcode = '23514', message = 'La operacion confirmada no tiene artefactos consistentes.';
    end if;
  elsif v_operacion.estado <> 'pending_staff' then
    raise exception using errcode = '55000', message = 'La operacion no esta pendiente de confirmacion del staff.';
  elsif v_operacion.expires_at is not null and v_operacion.expires_at <= pg_catalog.now() then
    raise exception using errcode = '55000', message = 'La operacion esta expirada.';
  else
    select coalesce(sum(m.puntos), 0::numeric) into v_saldo
    from public.fidelizacion_point_movements m
    where m.tenant_id = v_operacion.tenant_id and m.account_id = v_operacion.account_id;
    if v_saldo < v_operacion.puntos then
      raise exception using errcode = '23514', message = 'Saldo insuficiente para confirmar el canje.';
    end if;

    insert into public.fidelizacion_redemptions (
      tenant_id, account_id, reward_id, operation_id, puntos_requeridos, estado
    ) values (
      v_operacion.tenant_id, v_operacion.account_id, v_operacion.reward_id,
      v_operacion.id, v_operacion.puntos, 'confirmed'
    ) returning id into v_redemption_id;

    insert into public.fidelizacion_point_movements (
      tenant_id, account_id, tipo, puntos, descripcion, operation_id
    ) values (
      v_operacion.tenant_id, v_operacion.account_id, 'redeem', v_operacion.puntos_movimiento,
      'Canje confirmado por el staff', v_operacion.id
    );

    update public.fidelizacion_operations o
    set estado = 'confirmed', confirmed_at = pg_catalog.now()
    where o.id = v_operacion.id
    returning o.* into v_operacion;
  end if;

  select coalesce(sum(m.puntos), 0::numeric) into v_saldo
  from public.fidelizacion_point_movements m
  where m.tenant_id = v_operacion.tenant_id and m.account_id = v_operacion.account_id;

  return query select v_operacion.id, v_redemption_id, v_operacion.puntos,
    v_operacion.estado, v_operacion.confirmed_at, v_saldo;
end;
$$;

-- Nexar llama este RPC desde un contexto de servidor con service_role.
-- El UPDATE obtiene el bloqueo del comercio antes de tocar las operaciones.
create function public.fidelizacion_suspender_comercio(p_tenant_id uuid)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_canceladas bigint;
begin
  if p_tenant_id is null then
    raise exception using errcode = '22023', message = 'El comercio es obligatorio.';
  end if;

  update public.fidelizacion_tenants t
  set activo = false
  where t.id = p_tenant_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'El comercio no existe.';
  end if;

  update public.fidelizacion_operations o
  set estado = 'cancelled'
  where o.tenant_id = p_tenant_id and o.tipo = 'redeem'
    and o.estado in ('pending_customer', 'pending_staff');

  get diagnostics v_canceladas = row_count;
  return v_canceladas;
end;
$$;

revoke all on function public.fidelizacion_suspender_comercio(uuid) from public, anon, authenticated, service_role;
grant execute on function public.fidelizacion_suspender_comercio(uuid) to service_role;

comment on function public.fidelizacion_suspender_comercio(uuid) is
  'Suspensión manual de Nexar. Desactiva el comercio y cancela sus reservas pendientes sin asientos en el libro mayor.';

commit;
