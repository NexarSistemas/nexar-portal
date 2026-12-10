\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, aud, role)
values ('58000000-0000-4000-8000-000000000001', 'suspension@example.invalid', 'authenticated', 'authenticated');

insert into public.fidelizacion_tenants (id, slug, nombre, public_qr_code) values
  ('58000000-0000-4000-8000-000000000011', 'suspension-a', 'Comercio de prueba A', repeat('A', 32)),
  ('58000000-0000-4000-8000-000000000012', 'suspension-b', 'Comercio de prueba B', repeat('B', 32));

insert into public.fidelizacion_accounts (id, tenant_id, user_id)
select ('58000000-0000-4000-8000-00000000002' || n)::uuid,
  ('58000000-0000-4000-8000-00000000001' || n)::uuid,
  '58000000-0000-4000-8000-000000000001'
from generate_series(1, 2) n;

insert into public.fidelizacion_staff (tenant_id, user_id, rol)
values ('58000000-0000-4000-8000-000000000011', '58000000-0000-4000-8000-000000000001', 'admin');

insert into public.fidelizacion_rewards (id, tenant_id, nombre, puntos_requeridos) values
  ('58000000-0000-4000-8000-000000000031', '58000000-0000-4000-8000-000000000011', 'Premio A', 25),
  ('58000000-0000-4000-8000-000000000032', '58000000-0000-4000-8000-000000000012', 'Premio B', 25);

insert into public.fidelizacion_operations
  (id, tenant_id, account_id, tipo, puntos, estado, confirmed_at, idempotency_key)
values ('58000000-0000-4000-8000-000000000041', '58000000-0000-4000-8000-000000000011',
  '58000000-0000-4000-8000-000000000021', 'earn', 100, 'confirmed', now(), 'suspension-earn');

insert into public.fidelizacion_point_movements
  (tenant_id, account_id, tipo, puntos, operation_id)
values ('58000000-0000-4000-8000-000000000011', '58000000-0000-4000-8000-000000000021',
  'earn', 100, '58000000-0000-4000-8000-000000000041');

insert into public.fidelizacion_operations
  (id, tenant_id, account_id, tipo, puntos, estado, reward_id, reward_nombre, idempotency_key)
values
  ('58000000-0000-4000-8000-000000000042', '58000000-0000-4000-8000-000000000011', '58000000-0000-4000-8000-000000000021',
   'redeem', 15, 'pending_customer', '58000000-0000-4000-8000-000000000031', 'Nombre reservado A', 'suspension-reserva'),
  ('58000000-0000-4000-8000-000000000043', '58000000-0000-4000-8000-000000000011', '58000000-0000-4000-8000-000000000021',
   'redeem', 20, 'pending_staff', '58000000-0000-4000-8000-000000000031', null, 'suspension-anterior'),
  ('58000000-0000-4000-8000-000000000044', '58000000-0000-4000-8000-000000000011', '58000000-0000-4000-8000-000000000021',
   'redeem', 30, 'pending_staff', '58000000-0000-4000-8000-000000000031', 'Nombre al confirmar', 'suspension-confirmada'),
  ('58000000-0000-4000-8000-000000000045', '58000000-0000-4000-8000-000000000012', '58000000-0000-4000-8000-000000000022',
   'redeem', 25, 'pending_staff', '58000000-0000-4000-8000-000000000032', 'Nombre reservado B', 'suspension-otro');

-- Las pruebas de concurrencia usan estas mismas filas iniciales en sesiones separadas.
select set_config('request.jwt.claims', '{"sub":"58000000-0000-4000-8000-000000000001"}', true);
set local role authenticated;
select * from public.fidelizacion_confirmar_redeem('58000000-0000-4000-8000-000000000044');

do $$
begin
  perform public.fidelizacion_suspender_comercio('58000000-0000-4000-8000-000000000011');
  raise exception 'El admin del comercio pudo suspenderlo';
exception when insufficient_privilege then null;
end $$;

reset role;
set local role anon;
do $$
begin
  perform public.fidelizacion_suspender_comercio('58000000-0000-4000-8000-000000000011');
  raise exception 'Anon pudo suspender el comercio';
exception when insufficient_privilege then null;
end $$;

reset role;
set local role service_role;
do $$
begin
  begin
    perform public.fidelizacion_suspender_comercio(null);
    raise exception 'Se aceptó un ID nulo';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.fidelizacion_suspender_comercio('58000000-0000-4000-8000-000000000099');
    raise exception 'Se aceptó un comercio inexistente';
  exception when no_data_found then null;
  end;
  if public.fidelizacion_suspender_comercio('58000000-0000-4000-8000-000000000011') <> 2
    or public.fidelizacion_suspender_comercio('58000000-0000-4000-8000-000000000011') <> 0 then
    raise exception 'La suspensión debe cancelar dos pendientes una sola vez';
  end if;
end $$;

do $$
begin
  if (select activo from public.fidelizacion_tenants where slug = 'suspension-a')
    or not (select activo from public.fidelizacion_tenants where slug = 'suspension-b')
    or (select count(*) from public.fidelizacion_operations where estado = 'cancelled') <> 2
    or not exists (select 1 from public.fidelizacion_operations
      where idempotency_key = 'suspension-reserva' and estado = 'cancelled' and puntos = 15
      and reward_nombre = 'Nombre reservado A' and reward_id = '58000000-0000-4000-8000-000000000031')
    or not exists (select 1 from public.fidelizacion_operations
      where idempotency_key = 'suspension-anterior' and estado = 'cancelled' and puntos = 20 and reward_nombre is null)
    or not exists (select 1 from public.fidelizacion_operations
      where idempotency_key = 'suspension-confirmada' and estado = 'confirmed' and puntos = 30
      and reward_nombre = 'Nombre al confirmar')
    or not exists (select 1 from public.fidelizacion_operations
      where idempotency_key = 'suspension-otro' and estado = 'pending_staff' and puntos = 25
      and reward_nombre = 'Nombre reservado B')
    or (select count(*) from public.fidelizacion_redemptions where puntos_requeridos = 30) <> 1
    or (select count(*) from public.fidelizacion_point_movements) <> 2
    or (select sum(puntos) from public.fidelizacion_point_movements) <> 70 then
    raise exception 'La suspensión alteró saldo, datos históricos, confirmados u otro comercio';
  end if;
end $$;

update public.fidelizacion_tenants set activo = true where slug = 'suspension-a';
reset role;
set local role authenticated;

do $$
declare
  v_estado text;
  v_saldo numeric;
begin
  select estado into v_estado from public.fidelizacion_crear_redeem(
    '58000000-0000-4000-8000-000000000031', 'suspension-reserva', null);
  if v_estado is distinct from 'cancelled' then
    raise exception 'El reintento tras reactivar revivió una reserva cancelada';
  end if;
  begin
    perform public.fidelizacion_escanear_redeem(repeat('A', 32), '58000000-0000-4000-8000-000000000042');
    raise exception 'Se pudo escanear una reserva cancelada';
  exception when object_not_in_prerequisite_state then null;
  end;
  select estado into v_estado from public.fidelizacion_crear_redeem(
    '58000000-0000-4000-8000-000000000031', 'suspension-reserva-nueva', null);
  v_saldo := public.fidelizacion_obtener_saldo_cliente('58000000-0000-4000-8000-000000000021');
  if v_estado is distinct from 'pending_customer' or v_saldo is distinct from 70 then
    raise exception 'La reactivación debe aceptar reservas nuevas y preservar el saldo confirmado';
  end if;
end $$;

reset role;
set constraints all immediate;
rollback;
