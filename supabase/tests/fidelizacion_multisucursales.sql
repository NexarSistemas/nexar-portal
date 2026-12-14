\set ON_ERROR_STOP on
begin;

create function pg_temp.sucursal_id(n integer) returns uuid language sql immutable as $$
  select ('58500000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;

create function pg_temp.sucursal_login(n integer) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.sucursal_id(n))::text, true);
$$;

create function pg_temp.sucursal_debe_denegar(sentencia text) returns void language plpgsql as $$
begin
  execute sentencia;
  raise exception 'Se esperaba rechazo para %', sentencia;
exception when insufficient_privilege then null;
end;
$$;

insert into auth.users (id, email, aud, role)
select pg_temp.sucursal_id(n), 'sucursal-' || n || '@example.invalid', 'authenticated', 'authenticated'
from generate_series(1, 5) n;

insert into public.fidelizacion_tenants (id, slug, nombre, public_qr_code, activo)
select pg_temp.sucursal_id(n), 'multisucursales-' || n, 'Sucursal ' || n, repeat('MS' || n, 8), activo
from (values (11,true), (12,true), (13,true), (14,false), (15,true)) s(n,activo);

insert into public.fidelizacion_staff (tenant_id, user_id, rol, activo)
select pg_temp.sucursal_id(tenant), pg_temp.sucursal_id(usuario), rol, activo
from (values (11,1,'admin',true), (11,2,'admin',true), (12,2,'operador',true), (13,5,'admin',true),
  (14,2,'admin',true), (15,2,'admin',false)) s(tenant,usuario,rol,activo);

insert into public.fidelizacion_accounts (id, tenant_id, user_id)
values (pg_temp.sucursal_id(31), pg_temp.sucursal_id(11), pg_temp.sucursal_id(3)),
  (pg_temp.sucursal_id(32), pg_temp.sucursal_id(12), pg_temp.sucursal_id(3)),
  (pg_temp.sucursal_id(33), pg_temp.sucursal_id(13), pg_temp.sucursal_id(4));

insert into public.fidelizacion_rewards (id, tenant_id, nombre, puntos_requeridos)
values (pg_temp.sucursal_id(41), pg_temp.sucursal_id(11), 'Premio A', 20),
  (pg_temp.sucursal_id(42), pg_temp.sucursal_id(12), 'Premio B', 30),
  (pg_temp.sucursal_id(43), pg_temp.sucursal_id(13), 'Premio C', 40);

set local role anon;
select pg_temp.sucursal_debe_denegar('select public.fidelizacion_resumen_admin(pg_temp.sucursal_id(11))');
select pg_temp.sucursal_debe_denegar('select public.fidelizacion_listar_check_in_staff(pg_temp.sucursal_id(11))');
reset role;

set local role authenticated;
select pg_temp.sucursal_login(1);
do $$
begin
  if (select count(*) from public.fidelizacion_staff) <> 1
    or (select count(*) from public.fidelizacion_listar_clientes_staff('', 20, 0)) <> 1
    or (select count(*) from public.fidelizacion_listar_clientes_staff(pg_temp.sucursal_id(11), '', 20, 0, null)) <> 1
    or (select count(*) from public.fidelizacion_listar_recompensas_admin()) <> 1 then
    raise exception 'El usuario con una sola sucursal perdió su acceso';
  end if;
end;
$$;

select pg_temp.sucursal_login(2);
do $$
declare
  a uuid := pg_temp.sucursal_id(11);
  b uuid := pg_temp.sucursal_id(12);
  cuenta_a uuid := pg_temp.sucursal_id(31);
  cuenta_b uuid := pg_temp.sucursal_id(32);
  objetivo uuid;
  earn_a uuid;
  earn_b uuid;
begin
  if (select count(*) from public.fidelizacion_staff) <> 2
    or (select rol from public.fidelizacion_staff where tenant_id = a) is distinct from 'admin'
    or (select rol from public.fidelizacion_staff where tenant_id = b) is distinct from 'operador' then
    raise exception 'La lectura de membresías no respetó sus roles o estados';
  end if;
  perform pg_temp.sucursal_debe_denegar('select public.fidelizacion_listar_clientes_staff('''', 20, 0)');
  perform pg_temp.sucursal_debe_denegar('select public.fidelizacion_resumen_admin()');
  if (select account_id from public.fidelizacion_listar_clientes_staff(a, '', 20, 0, null)) is distinct from cuenta_a
    or (select account_id from public.fidelizacion_listar_clientes_staff(b, '', 20, 0, null)) is distinct from cuenta_b
    or exists (select 1 from public.fidelizacion_listar_clientes_staff(a, '', 20, 0, cuenta_b)) then
    raise exception 'La búsqueda mezcló cuentas de dos sucursales';
  end if;
  foreach objetivo in array array[pg_temp.sucursal_id(13), pg_temp.sucursal_id(14), pg_temp.sucursal_id(15), null] loop
    perform pg_temp.sucursal_debe_denegar(format('select public.fidelizacion_listar_clientes_staff(%L, '''', 20, 0, null)', objetivo));
    perform pg_temp.sucursal_debe_denegar(format('select public.fidelizacion_listar_check_in_staff(%L)', objetivo));
  end loop;
  if (select id from public.fidelizacion_listar_recompensas_admin(a)) is distinct from pg_temp.sucursal_id(41) then
    raise exception 'El catálogo de administrador se mezcló entre sucursales';
  end if;
  perform pg_temp.sucursal_debe_denegar(format('select public.fidelizacion_listar_recompensas_admin(%L)', b));
  perform pg_temp.sucursal_debe_denegar(format('select public.fidelizacion_resumen_admin(%L)', b));
  perform pg_temp.sucursal_debe_denegar(format('select public.fidelizacion_guardar_recompensa_admin(%L, null, ''Premio'', null, 10)', b));
  perform pg_temp.sucursal_debe_denegar(format('select public.fidelizacion_guardar_recompensa_admin(%L, %L, ''Premio'', null, 10)', a, pg_temp.sucursal_id(42)));
  perform pg_temp.sucursal_debe_denegar(format('select public.fidelizacion_cambiar_estado_recompensa_admin(%L, %L, false)', a, pg_temp.sucursal_id(42)));
  perform public.fidelizacion_guardar_recompensa_admin(a, pg_temp.sucursal_id(41), 'Premio A editado', null, 20);
  perform public.fidelizacion_cambiar_estado_recompensa_admin(a, pg_temp.sucursal_id(41), true);
  perform pg_temp.sucursal_debe_denegar(format('select public.fidelizacion_crear_earn(%L, %L, 100, ''cruzado'', null)', a, cuenta_b));
  select operation_id into strict earn_a from public.fidelizacion_crear_earn(a, cuenta_a, 120, 'multisucursales-earn', null);
  select operation_id into strict earn_b from public.fidelizacion_crear_earn(b, cuenta_b, 90, 'multisucursales-earn', null);
  if earn_a = earn_b or (select operation_id from public.fidelizacion_crear_earn(a, cuenta_a, 120, 'multisucursales-earn', null)) <> earn_a then
    raise exception 'La idempotencia no quedó aislada por sucursal';
  end if;
  perform set_config('nexar_test.earn_a', earn_a::text, true);
  perform set_config('nexar_test.earn_b', earn_b::text, true);
end;
$$;

-- Los argumentos nombrados reproducen las llamadas de Android 1.9.5+15.
select pg_temp.sucursal_login(3);
do $$
declare
  cuenta_a uuid := pg_temp.sucursal_id(31);
  cuenta_b uuid := pg_temp.sucursal_id(32);
  qr_a text := repeat('MS11', 8);
  qr_b text := repeat('MS12', 8);
  earn_a uuid := current_setting('nexar_test.earn_a')::uuid;
  earn_b uuid := current_setting('nexar_test.earn_b')::uuid;
  redeem_a uuid;
  redeem_b uuid;
  cancel_android uuid;
  visita uuid;
begin
  if (select account_id from public.fidelizacion_registrar_cuenta_cliente(p_public_qr_code => qr_a)) is distinct from cuenta_a
    or (select operation_id from public.fidelizacion_obtener_earn_pendientes(p_public_qr_code => qr_a)) is distinct from earn_a then
    raise exception 'El alta idempotente o la consulta QR de Android cambió de contrato';
  end if;
  perform pg_temp.sucursal_debe_denegar(format('select public.fidelizacion_confirmar_earn(%L, %L)', qr_a, earn_b));
  perform public.fidelizacion_confirmar_earn(p_public_qr_code => qr_a, p_operation_id => earn_a);
  perform public.fidelizacion_confirmar_earn(p_public_qr_code => qr_b, p_operation_id => earn_b);
  if (select count(*) from public.fidelizacion_rewards) <> 2
    or public.fidelizacion_obtener_saldo_cliente(p_account_id => cuenta_a) <> 120
    or public.fidelizacion_obtener_saldo_cliente(p_account_id => cuenta_b) <> 90 then
    raise exception 'El catálogo o los saldos del cliente se mezclaron';
  end if;
  select operation_id into strict redeem_a from public.fidelizacion_crear_redeem(
    p_reward_id => pg_temp.sucursal_id(41), p_idempotency_key => 'multisucursales-redeem', p_expires_at => null);
  select operation_id into strict redeem_b from public.fidelizacion_crear_redeem(
    p_reward_id => pg_temp.sucursal_id(42), p_idempotency_key => 'multisucursales-redeem', p_expires_at => null);
  select operation_id into strict cancel_android from public.fidelizacion_crear_redeem(
    p_reward_id => pg_temp.sucursal_id(42), p_idempotency_key => 'multisucursales-cancelar', p_expires_at => null);
  if (select estado from public.fidelizacion_cancelar_redeem(p_operation_id => cancel_android)) is distinct from 'cancelled'
    or (select id from public.fidelizacion_obtener_operaciones_pendientes(p_account_id => cuenta_a)) is distinct from redeem_a then
    raise exception 'La cancelación previa al escaneo o la consulta de pendientes de Android cambió';
  end if;
  perform pg_temp.sucursal_debe_denegar(format('select public.fidelizacion_escanear_redeem(%L, %L)', qr_a, redeem_b));
  perform public.fidelizacion_escanear_redeem(p_public_qr_code => qr_a, p_operation_id => redeem_a);
  perform public.fidelizacion_escanear_redeem(p_public_qr_code => qr_b, p_operation_id => redeem_b);
  select intento_id into strict visita from public.fidelizacion_emitir_intento_check_in();
  perform public.fidelizacion_registrar_check_in(p_public_qr_code => qr_a, p_intento_id => visita);
  perform set_config('nexar_test.redeem_a', redeem_a::text, true);
  perform set_config('nexar_test.redeem_b', redeem_b::text, true);
end;
$$;

select pg_temp.sucursal_login(2);
do $$
declare
  a uuid := pg_temp.sucursal_id(11);
  b uuid := pg_temp.sucursal_id(12);
  redeem_a uuid := current_setting('nexar_test.redeem_a')::uuid;
  redeem_b uuid := current_setting('nexar_test.redeem_b')::uuid;
  confirmado text;
  cancelado text;
begin
  if (select account_id from public.fidelizacion_listar_check_in_staff(a)) is distinct from pg_temp.sucursal_id(31)
    or exists (select 1 from public.fidelizacion_listar_check_in_staff(b)) then
    raise exception 'Visita visible en la sucursal equivocada';
  end if;
  perform pg_temp.sucursal_debe_denegar(format('select public.fidelizacion_confirmar_redeem(%L, %L)', a, redeem_b));
  perform pg_temp.sucursal_debe_denegar(format('select public.fidelizacion_cancelar_redeem(%L, %L)', b, redeem_a));
  select estado into strict confirmado from public.fidelizacion_confirmar_redeem(a, redeem_a);
  select estado into strict cancelado from public.fidelizacion_cancelar_redeem(b, redeem_b);
  if confirmado is distinct from 'confirmed' or cancelado is distinct from 'cancelled'
    or (public.fidelizacion_resumen_admin(a)->>'canjes_confirmados') is distinct from '1'
    or (select saldo from public.fidelizacion_listar_clientes_staff(a, '', 20, 0, null)) is distinct from 100::numeric
    or (select saldo from public.fidelizacion_listar_clientes_staff(b, '', 20, 0, null)) is distinct from 90::numeric then
    raise exception 'Canjes, indicadores o saldos de mostrador inconsistentes por sucursal';
  end if;
end;
$$;

select pg_temp.sucursal_login(3);
do $$
declare
  a uuid := pg_temp.sucursal_id(11);
  b uuid := pg_temp.sucursal_id(12);
begin
  if (select sum(puntos) from public.fidelizacion_point_movements where tenant_id = a) is distinct from 100::numeric
    or (select sum(puntos) from public.fidelizacion_point_movements where tenant_id = b) is distinct from 90::numeric
    or (select count(*) from public.fidelizacion_redemptions where tenant_id = a) <> 1
    or (select count(*) from public.fidelizacion_redemptions where tenant_id = b) <> 0 then
    raise exception 'El libro mayor o los canjes cruzaron sucursales';
  end if;
end;
$$;

select pg_temp.sucursal_login(4);
do $$
begin
  if exists (select 1 from public.fidelizacion_operations)
    or exists (select 1 from public.fidelizacion_point_movements)
    or exists (select 1 from public.fidelizacion_redemptions)
    or (select count(*) from public.fidelizacion_rewards) <> 1 then
    raise exception 'RLS expuso datos de otra sucursal al cliente externo';
  end if;
end;
$$;
reset role;

set local role service_role;
select public.fidelizacion_guardar_identidad_negocios(pg_temp.sucursal_id(2), pg_temp.sucursal_id(11), 'Centro', '#183e34', null);
select pg_temp.sucursal_debe_denegar($q$select public.fidelizacion_guardar_identidad_negocios(
  pg_temp.sucursal_id(2), pg_temp.sucursal_id(12), 'Nombre cruzado', null, null)$q$);
reset role;

do $$
begin
  if not exists (select 1 from public.fidelizacion_tenants
    where id = pg_temp.sucursal_id(11) and nombre = 'Centro' and public_qr_code = repeat('MS11', 8))
    or not exists (select 1 from public.fidelizacion_tenants
    where id = pg_temp.sucursal_id(12) and nombre = 'Sucursal 12' and public_qr_code = repeat('MS12', 8)) then
    raise exception 'La identidad comercial alteró el QR o modificó otra sucursal';
  end if;
end;
$$;

rollback;
