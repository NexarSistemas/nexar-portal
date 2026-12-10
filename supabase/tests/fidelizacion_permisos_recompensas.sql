\set ON_ERROR_STOP on
begin;

create function pg_temp.fixture_id(p_id integer) returns uuid language sql immutable as $$
  select ('57000000-0000-4000-8000-' || pg_catalog.lpad(p_id::text, 12, '0'))::uuid;
$$;
create function pg_temp.identidad(p_id integer) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.fixture_id(p_id))::text, true);
$$;
create function pg_temp.verificar(p_ok boolean, p_detalle text) returns void language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception '%', p_detalle; end if;
end $$;
create function pg_temp.debe_fallar(p_sql text, p_sqlstate text default '42501') returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'Se esperaba SQLSTATE % en %', p_sqlstate, p_sql;
exception when others then
  if sqlstate <> p_sqlstate then raise; end if;
end $$;
create function pg_temp.operacion(p_clave text) returns uuid language sql stable as $$
  select current_setting('fixture.' || p_clave)::uuid;
$$;

insert into auth.users (id, email, aud, role)
select pg_temp.fixture_id(n), 'pr1-' || n || '@example.invalid', 'authenticated', 'authenticated'
from generate_series(1, 8) n;

insert into public.fidelizacion_tenants (id, slug, nombre, public_qr_code) values
  (pg_temp.fixture_id(11), 'pr1-a', 'Comercio de prueba A', repeat('A', 32)),
  (pg_temp.fixture_id(12), 'pr1-b', 'Comercio de prueba B', repeat('B', 32));
insert into public.fidelizacion_staff (tenant_id, user_id, rol, activo) values
  (pg_temp.fixture_id(11), pg_temp.fixture_id(3), 'operador', true),
  (pg_temp.fixture_id(12), pg_temp.fixture_id(4), 'operador', true),
  (pg_temp.fixture_id(11), pg_temp.fixture_id(5), 'admin', true),
  (pg_temp.fixture_id(12), pg_temp.fixture_id(6), 'admin', true),
  (pg_temp.fixture_id(11), pg_temp.fixture_id(7), 'admin', false),
  (pg_temp.fixture_id(11), pg_temp.fixture_id(8), 'admin', true),
  (pg_temp.fixture_id(12), pg_temp.fixture_id(8), 'operador', true);
insert into public.fidelizacion_accounts (id, tenant_id, user_id) values
  (pg_temp.fixture_id(21), pg_temp.fixture_id(11), pg_temp.fixture_id(1)),
  (pg_temp.fixture_id(22), pg_temp.fixture_id(12), pg_temp.fixture_id(2));
insert into public.fidelizacion_rewards (id, tenant_id, nombre, puntos_requeridos) values
  (pg_temp.fixture_id(31), pg_temp.fixture_id(11), 'Premio original A', 30),
  (pg_temp.fixture_id(32), pg_temp.fixture_id(12), 'Premio B', 40);
insert into public.fidelizacion_operations
  (id, tenant_id, account_id, tipo, puntos, reward_id, estado, idempotency_key)
values
  (pg_temp.fixture_id(41), pg_temp.fixture_id(11), pg_temp.fixture_id(21), 'redeem',
    10, pg_temp.fixture_id(31), 'pending_staff', 'pr1-anterior');

set local role anon;
select pg_temp.debe_fallar('select * from public.fidelizacion_listar_recompensas_admin()');
reset role;

set local role authenticated;
do $$
declare
  n integer;
begin
  foreach n in array array[1, 2, 3, 4, 7, 8] loop
    perform pg_temp.identidad(n);
    perform pg_temp.debe_fallar('select * from public.fidelizacion_listar_recompensas_admin()');
    perform pg_temp.debe_fallar($q$select public.fidelizacion_guardar_recompensa_admin(null, 'Otro', null, 10)$q$);
    perform pg_temp.debe_fallar($q$select public.fidelizacion_cambiar_estado_recompensa_admin(pg_temp.fixture_id(31), false)$q$);
    perform pg_temp.debe_fallar('update public.fidelizacion_rewards set activa = false');
  end loop;
end $$;

select pg_temp.identidad(5);
select pg_temp.verificar((select array_agg(id) from public.fidelizacion_listar_recompensas_admin()) =
  array[pg_temp.fixture_id(31)], 'Admin A solo lista sus recompensas');
select pg_temp.verificar((select count(*) from public.fidelizacion_staff) = 1, 'Admin A solo lee su membresía');
select pg_temp.debe_fallar($q$select public.fidelizacion_guardar_recompensa_admin(pg_temp.fixture_id(32), 'Ajeno', null, 15)$q$);
select pg_temp.debe_fallar($q$select public.fidelizacion_cambiar_estado_recompensa_admin(pg_temp.fixture_id(32), false)$q$);
select pg_temp.debe_fallar($q$insert into public.fidelizacion_rewards (tenant_id, nombre, puntos_requeridos)
  values (pg_temp.fixture_id(11), 'Directo', 1)$q$);
select pg_temp.debe_fallar('update public.fidelizacion_rewards set tenant_id = pg_temp.fixture_id(12)');
select pg_temp.debe_fallar('delete from public.fidelizacion_rewards where id = pg_temp.fixture_id(31)');
select pg_temp.debe_fallar($q$select public.fidelizacion_guardar_recompensa_admin(null, E' \t\n', null, 1)$q$, '22023');
select pg_temp.debe_fallar($q$select public.fidelizacion_guardar_recompensa_admin(null, 'Cero', null, 0)$q$, '22023');
select pg_temp.debe_fallar($q$select public.fidelizacion_guardar_recompensa_admin(null, 'Nulo', null, null)$q$, '22023');

select pg_temp.identidad(6);
select pg_temp.verificar((select array_agg(id) from public.fidelizacion_listar_recompensas_admin()) =
  array[pg_temp.fixture_id(32)], 'Admin B solo lista sus recompensas');
select pg_temp.debe_fallar($q$select public.fidelizacion_guardar_recompensa_admin(pg_temp.fixture_id(31), 'Ajeno', null, 15)$q$);
select public.fidelizacion_guardar_recompensa_admin(pg_temp.fixture_id(32), 'Premio B editado', null, 40);
select set_config('fixture.premio_b', public.fidelizacion_guardar_recompensa_admin(null, ' Premio nuevo B ', ' Ficticio ', 9007199254740993)::text, true);
select pg_temp.verificar((select nombre = 'Premio nuevo B' and descripcion = 'Ficticio' and puntos_requeridos = '9007199254740993' and activa
  from public.fidelizacion_listar_recompensas_admin() where id = pg_temp.operacion('premio_b')), 'Creación y normalización de datos');

select pg_temp.identidad(4);
select pg_temp.verificar((select count(*) from public.fidelizacion_buscar_cuenta_staff('pr1-1@example.invalid')) = 0,
  'Operador B no encuentra al cliente A');
select pg_temp.verificar((select account_id from public.fidelizacion_buscar_cuenta_staff('pr1-2@example.invalid')) = pg_temp.fixture_id(22),
  'Operador B encuentra solamente su cliente');
select pg_temp.verificar((select count(*) from public.fidelizacion_operations) = 0, 'Operador B no ve pendientes de A');
select pg_temp.debe_fallar('select * from public.fidelizacion_confirmar_redeem(pg_temp.fixture_id(41))');
select pg_temp.debe_fallar($q$select * from public.fidelizacion_crear_earn(pg_temp.fixture_id(21), 100, 'ajeno', null)$q$);

select pg_temp.identidad(3);
select pg_temp.verificar((select account_id from public.fidelizacion_listar_clientes_staff('', 20, 0)) = pg_temp.fixture_id(21),
  'Operador A lista solo los clientes de su comercio');
select pg_temp.verificar((select count(*) from public.fidelizacion_accounts) = 0, 'Staff accede a los clientes por RPC');
select pg_temp.verificar((select count(*) from public.fidelizacion_rewards) = 0, 'Operador no lee el catálogo de gestión');
select pg_temp.verificar((select id from public.fidelizacion_operations) = pg_temp.fixture_id(41), 'Operador A ve sus pendientes');
select pg_temp.debe_fallar('select idempotency_key from public.fidelizacion_operations');
select pg_temp.debe_fallar('select configuracion from public.fidelizacion_tenants');
select set_config('fixture.earn', operation_id::text, true)
from public.fidelizacion_crear_earn(pg_temp.fixture_id(21), 200, 'pr1-earn', null);

select pg_temp.identidad(1);
select pg_temp.verificar((select array_agg(id) from public.fidelizacion_rewards) = array[pg_temp.fixture_id(31)], 'Catálogo A aislado');
select pg_temp.debe_fallar($q$select * from public.fidelizacion_crear_redeem(pg_temp.fixture_id(32), 'ajeno', null)$q$);
select pg_temp.verificar((select operation_id from public.fidelizacion_obtener_earn_pendientes(repeat('A', 32))) = pg_temp.operacion('earn'),
  'El QR localiza la acreditación sin crear un movimiento');
select pg_temp.verificar(public.fidelizacion_obtener_saldo_cliente(pg_temp.fixture_id(21)) = 0, 'Saldo previo a acreditar');
select pg_temp.verificar((select estado = 'confirmed' from public.fidelizacion_confirmar_earn(repeat('A', 32), pg_temp.operacion('earn'))),
  'Acreditación por QR confirmada');
select public.fidelizacion_confirmar_earn(repeat('A', 32), pg_temp.operacion('earn'));

select set_config('fixture.checkin', intento_id::text, true) from public.fidelizacion_emitir_intento_check_in();
select pg_temp.verificar((select account_id from public.fidelizacion_registrar_check_in(repeat('A', 32), pg_temp.operacion('checkin'))) =
  pg_temp.fixture_id(21), 'QR de check-in conserva la cuenta');

select set_config('fixture.confirmar', operation_id::text, true)
from public.fidelizacion_crear_redeem(pg_temp.fixture_id(31), 'pr1-confirmar', null);
select set_config('fixture.cancelar_cliente', operation_id::text, true)
from public.fidelizacion_crear_redeem(pg_temp.fixture_id(31), 'pr1-cancelar-cliente', null);
select set_config('fixture.cancelar_staff', operation_id::text, true)
from public.fidelizacion_crear_redeem(pg_temp.fixture_id(31), 'pr1-cancelar-staff', null);
select set_config('fixture.expirar', operation_id::text, true)
from public.fidelizacion_crear_redeem(pg_temp.fixture_id(31), 'pr1-expirar', null);
select pg_temp.verificar(public.fidelizacion_obtener_saldo_cliente(pg_temp.fixture_id(21)) = 200, 'Reservar conserva saldo confirmado');

select pg_temp.identidad(2);
select pg_temp.verificar((select count(*) from public.fidelizacion_rewards) = 2, 'Cliente B ve solo las dos recompensas activas de B');
select pg_temp.verificar((select count(*) from public.fidelizacion_operations) = 0, 'Cliente B no ve operaciones de A');
select pg_temp.identidad(4);
select pg_temp.verificar((select count(*) from public.fidelizacion_listar_check_in_staff()) = 0, 'Check-in invisible para operador B');
select pg_temp.identidad(3);
select pg_temp.verificar((select account_id from public.fidelizacion_listar_check_in_staff()) = pg_temp.fixture_id(21), 'El operador A ve el check-in vigente');
select pg_temp.verificar((select count(*) from public.fidelizacion_point_movements) = 0, 'Operador no lista el libro mayor');

select pg_temp.identidad(5);
select public.fidelizacion_guardar_recompensa_admin(pg_temp.fixture_id(31), 'Premio editado A', null, 100);
select pg_temp.identidad(1);
select pg_temp.verificar((select nombre = 'Premio editado A' and puntos_requeridos = 100 from public.fidelizacion_rewards),
  'El catálogo activo refleja la edición');
select pg_temp.debe_fallar($q$select * from public.fidelizacion_crear_redeem(pg_temp.fixture_id(31), 'pr1-sin-disponible', null)$q$, '23514');
select pg_temp.identidad(5);
select public.fidelizacion_cambiar_estado_recompensa_admin(pg_temp.fixture_id(31), false);
select pg_temp.verificar((select not activa from public.fidelizacion_listar_recompensas_admin()), 'Admin A sigue viendo el premio pausado');

select pg_temp.identidad(1);
select pg_temp.verificar((select count(*) from public.fidelizacion_rewards) = 0, 'Pausado no reaparece en catálogo');
select pg_temp.debe_fallar($q$select * from public.fidelizacion_crear_redeem(pg_temp.fixture_id(31), 'pr1-pausado', null)$q$);
select pg_temp.verificar((select operation_id = pg_temp.operacion('confirmar') and puntos = 30 and estado = 'pending_customer'
  from public.fidelizacion_crear_redeem(pg_temp.fixture_id(31), 'pr1-confirmar', null)), 'Reintento conserva ID y costo en pausa');
select pg_temp.verificar((select count(*) from public.fidelizacion_operations
  where tipo = 'redeem' and reward_nombre = 'Premio original A' and puntos = 30) = 4, 'Las cuatro reservas guardan el nombre y costo originales');
select pg_temp.verificar((select reward_nombre is null and puntos = 10 from public.fidelizacion_operations where id = pg_temp.fixture_id(41)),
  'La reserva anterior conserva el costo y nombre desconocido');
select pg_temp.verificar((select estado = 'pending_staff' from public.fidelizacion_escanear_redeem(repeat('A', 32), pg_temp.operacion('confirmar'))),
  'Se puede escanear el QR con el premio pausado');
select public.fidelizacion_escanear_redeem(repeat('A', 32), pg_temp.operacion('cancelar_staff'));
select public.fidelizacion_escanear_redeem(repeat('A', 32), pg_temp.operacion('expirar'));
select pg_temp.verificar((select estado = 'cancelled' from public.fidelizacion_cancelar_redeem(pg_temp.operacion('cancelar_cliente'))),
  'La pausa permite cancelar antes del escaneo');
reset role;

-- Avanzar el vencimiento solo en el fixture, conservando la restricción creada < vencimiento.
update public.fidelizacion_operations
set created_at = now() - interval '2 minutes', expires_at = now() - interval '1 minute'
where id = pg_temp.operacion('expirar');

set local role authenticated;
select pg_temp.identidad(3);
select pg_temp.debe_fallar('select * from public.fidelizacion_confirmar_redeem(pg_temp.operacion(''expirar''))', '55000');
select pg_temp.verificar((select estado = 'cancelled' from public.fidelizacion_cancelar_redeem(pg_temp.operacion('cancelar_staff'))),
  'La pausa permite cancelar después del escaneo');
select pg_temp.verificar((select estado = 'confirmed' and puntos = 30 and saldo = 170
  from public.fidelizacion_confirmar_redeem(pg_temp.operacion('confirmar'))), 'Confirma por el costo reservado');
select pg_temp.verificar((select estado = 'confirmed' and puntos = 30 and saldo = 170
  from public.fidelizacion_confirmar_redeem(pg_temp.operacion('confirmar'))), 'La confirmación repetida no duplica el débito');
select pg_temp.verificar((select estado = 'confirmed' and puntos = 10 and saldo = 160
  from public.fidelizacion_confirmar_redeem(pg_temp.fixture_id(41))), 'El canje anterior se confirma durante la pausa');
select pg_temp.verificar((select count(*) from public.fidelizacion_redemptions) = 0, 'Staff no lista el historial de canjes');
select pg_temp.verificar((select count(*) from public.fidelizacion_operations where estado = 'confirmed') = 0, 'Staff no lista operaciones confirmadas');

select pg_temp.identidad(5);
select public.fidelizacion_cambiar_estado_recompensa_admin(pg_temp.fixture_id(31), true);
select pg_temp.identidad(1);
select pg_temp.verificar((select count(*) from public.fidelizacion_obtener_operaciones_pendientes(pg_temp.fixture_id(21))) = 0,
  'El contrato de pendientes cliente omite vencidas, canceladas y confirmadas');
select pg_temp.verificar((select nombre from public.fidelizacion_rewards) = 'Premio editado A', 'El premio reactivado vuelve al catálogo');
select set_config('fixture.reactivada', operation_id::text, true)
from public.fidelizacion_crear_redeem(pg_temp.fixture_id(31), 'pr1-reactivada', null);
select pg_temp.verificar((select reward_nombre = 'Premio editado A' and puntos = 100
  from public.fidelizacion_operations where id = pg_temp.operacion('reactivada')), 'Tras reactivar se usa el nombre y costo nuevos');
select pg_temp.verificar((select count(*) = 3 and sum(puntos) = 160 from public.fidelizacion_point_movements),
  'El historial cliente conserva una acreditación y exactamente dos débitos');
select pg_temp.verificar((
  select o.reward_nombre = 'Premio original A'
  from public.fidelizacion_point_movements m
  join public.fidelizacion_operations o
    on (o.tenant_id, o.id, o.account_id, o.tipo, o.puntos_movimiento)
      = (m.tenant_id, m.operation_id, m.account_id, m.tipo, m.puntos)
  where m.operation_id = pg_temp.operacion('confirmar')
), 'La relación del historial puede leer el nombre reservado con los grants de cliente');
select pg_temp.verificar((select count(*) = 2 and sum(puntos_requeridos) = 40
  from public.fidelizacion_redemptions where reward_id = pg_temp.fixture_id(31) and estado = 'confirmed'),
  'Conserva recompensa, importes e historial de canjes confirmados');

reset role;
set constraints all immediate;
update public.fidelizacion_tenants set activo = false where id = pg_temp.fixture_id(12);
set local role authenticated;
select pg_temp.identidad(6);
select pg_temp.debe_fallar('select * from public.fidelizacion_listar_recompensas_admin()');
select pg_temp.debe_fallar($q$select public.fidelizacion_guardar_recompensa_admin(null, 'Bloqueada', null, 10)$q$);
reset role;
rollback;
