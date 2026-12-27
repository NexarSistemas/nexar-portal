-- Solo PostgreSQL aislado. Identidades sintéticas sin credenciales, con rollback.
begin;

create function pg_temp.test_id(n integer) returns uuid
language sql immutable as $$
  select ('ad2c972b-536f-471e-b527-' || lpad(n::text, 12, '0'))::uuid;
$$;

create function pg_temp.comprobar(ok boolean, detalle text) returns void
language plpgsql as $$
begin
  if ok is distinct from true then raise exception '%', detalle; end if;
end;
$$;

create function pg_temp.crear_venta(vendedor integer, clave integer) returns public.ventas
language sql as $$
  select public.crear_venta_manual(
    pg_temp.test_id(31), pg_temp.test_id(vendedor), '2026-01-01', 'ARS',
    jsonb_build_array(jsonb_build_object(
      'producto_id', pg_temp.test_id(41), 'plan_id', pg_temp.test_id(42), 'cantidad', 2
    )),
    pg_temp.test_id(clave)
  );
$$;

insert into auth.users (id)
select pg_temp.test_id(n) from generate_series(1, 7) n;

insert into public.vendedores (id, codigo_vendedor, nombre, apellido, dni, email, modalidad_comercial)
values
  (pg_temp.test_id(11), 'TEST-ROLES-A', 'Persona', 'Uno', '99999011', 'uno@example.invalid', 'ambos'),
  (pg_temp.test_id(12), 'TEST-ROLES-B', 'Persona', 'Dos', '99999012', 'dos@example.invalid', 'ambos');

insert into public.perfiles (user_id, nombre, rol, vendedor_id, activo) values
  (pg_temp.test_id(1), 'Nexar', 'admin', null, true),
  (pg_temp.test_id(2), 'Comercial', 'admin_comercial', pg_temp.test_id(11), true),
  (pg_temp.test_id(3), 'Vendedor A', 'vendedor', pg_temp.test_id(11), true),
  (pg_temp.test_id(4), 'Vendedor B', 'vendedor', pg_temp.test_id(12), true),
  (pg_temp.test_id(5), 'Referidor A', 'referidor', pg_temp.test_id(11), true),
  (pg_temp.test_id(6), 'Referidor B', 'referidor', pg_temp.test_id(12), true),
  (pg_temp.test_id(7), 'Inactivo', 'admin_comercial', pg_temp.test_id(11), false);

insert into public.referidos (id, vendedor_id, nombre_contacto, telefono, email, protegido_hasta)
values
  (pg_temp.test_id(21), pg_temp.test_id(11), 'Referido A', '5550101', 'lead-a@example.invalid', now() + interval '1 day'),
  (pg_temp.test_id(22), pg_temp.test_id(12), 'Referido B', '5550102', 'lead-b@example.invalid', now() + interval '1 day');

insert into public.clientes (id, nombre_completo, email, tipo_documento, numero_documento)
values (pg_temp.test_id(31), 'Cliente de prueba', 'cliente@example.invalid', 'DNI', '99999131');
insert into public.productos (id, codigo, nombre) values (pg_temp.test_id(41), 'TEST-ROLES', 'Producto de prueba');
insert into public.planes (id, producto_id, codigo, nombre)
values (pg_temp.test_id(42), pg_temp.test_id(41), 'TEST', 'Plan de prueba');
insert into public.precios (id, plan_id, moneda, importe, modalidad_cobro, vigente_desde)
values (pg_temp.test_id(43), pg_temp.test_id(42), 'ARS', 125, 'unico', '2025-01-01');

insert into public.ventas (id, cliente_id, vendedor_id, moneda, importe_total, creado_por_user_id)
values (pg_temp.test_id(51), pg_temp.test_id(31), pg_temp.test_id(11), 'ARS', 100, pg_temp.test_id(2));
select pg_temp.comprobar(
  (select creado_por_user_id is null from public.ventas where id = pg_temp.test_id(51)),
  'Una inserción de servicio sin sesión no puede inventar un autor'
);

insert into public.comisiones (vendedor_id, venta_id, codigo_vendedor, producto, tipo, monto, porcentaje, estado)
values (pg_temp.test_id(11), pg_temp.test_id(51), 'TEST-ROLES-A', 'Producto de prueba', 'alta', 10, 10, 'pendiente');

set local role authenticated;
select set_config('request.jwt.claim.sub', pg_temp.test_id(2)::text, true);
select pg_temp.comprobar(not app_private.es_admin(), 'El comercial no adquiere el rol general');
select pg_temp.comprobar((select count(*) = 1 from public.perfiles), 'El comercial solo ve su perfil');
select pg_temp.comprobar((select count(id) = 2 from public.vendedores_actividad_comercial where id in (pg_temp.test_id(11), pg_temp.test_id(12))), 'El comercial ve ambas fichas en la proyección');
select pg_temp.comprobar((select count(id) = 0 from public.vendedores where id in (pg_temp.test_id(11), pg_temp.test_id(12))), 'El comercial no lee las columnas legacy de vendedores');
select pg_temp.comprobar((select count(id) = 2 from public.referidos where id in (pg_temp.test_id(21), pg_temp.test_id(22))), 'El comercial ve ambos referidos');
select pg_temp.comprobar((select count(id) = 1 from public.comisiones_actividad_comercial where venta_id = pg_temp.test_id(51)), 'El comercial puede leer comisiones vinculadas en la proyección');
select pg_temp.comprobar((select count(id) = 0 from public.comisiones where venta_id = pg_temp.test_id(51)), 'El comercial no lee claves de licencia de las comisiones');
select pg_temp.comprobar((select count(*) = 1 from public.buscar_clientes_para_venta('cliente@example.invalid')), 'Búsqueda comercial exacta por email');
select pg_temp.comprobar((select count(*) = 0 from public.buscar_clientes_para_venta('%')), 'Búsqueda comercial corta vacía');
select pg_temp.comprobar((select count(*) = 0 from public.clientes where id = pg_temp.test_id(31)), 'El comercial no accede al directorio');

do $$
declare
  propia public.ventas := pg_temp.crear_venta(11, 61);
  tercero public.ventas := pg_temp.crear_venta(12, 62);
  reintento public.ventas := pg_temp.crear_venta(12, 62);
begin
  perform pg_temp.comprobar(propia.creado_por_user_id = pg_temp.test_id(2) and propia.vendedor_id = pg_temp.test_id(11), 'Venta atribuida a ficha propia');
  perform pg_temp.comprobar(tercero.creado_por_user_id = pg_temp.test_id(2) and tercero.vendedor_id = pg_temp.test_id(12), 'Venta atribuida a tercero');
  perform pg_temp.comprobar(tercero.id = reintento.id and tercero.importe_total = 250, 'Idempotencia y precio aplicado');
  perform pg_temp.comprobar((select count(*) = 1 from public.venta_items where venta_id = tercero.id and precio_unitario = 125 and producto_nombre = 'Producto de prueba'), 'Snapshot único');
  update public.perfiles set rol = 'admin' where user_id = auth.uid();
  perform pg_temp.comprobar(not found, 'El comercial no puede elevar su rol');
  begin
    update public.ventas set creado_por_user_id = pg_temp.test_id(1) where id = tercero.id;
    raise exception 'El navegador pudo editar autoría';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.ventas (cliente_id, vendedor_id, moneda, importe_total)
    values (pg_temp.test_id(31), pg_temp.test_id(11), 'ARS', 1);
    raise exception 'El navegador pudo evitar la RPC';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', pg_temp.test_id(1)::text, true);
select pg_temp.comprobar(app_private.es_admin(), 'Administrador general conserva el rol');
select pg_temp.comprobar((pg_temp.crear_venta(12, 63)).creado_por_user_id = pg_temp.test_id(1), 'Alta del administrador general');
do $$
begin
  perform pg_temp.crear_venta(12, 62);
  raise exception 'Un operador recuperó la operación idempotente de otro';
exception when unique_violation then null;
end;
$$;

select set_config('request.jwt.claim.sub', pg_temp.test_id(3)::text, true);
select pg_temp.comprobar((select count(*) = 2 from public.ventas where cliente_id = pg_temp.test_id(31)), 'Vendedor A ve actividad propia');
select pg_temp.comprobar((select count(*) = 0 from public.ventas where vendedor_id = pg_temp.test_id(12)), 'Vendedor A no ve ventas del B');
select pg_temp.comprobar((select count(id) = 1 from public.comisiones where venta_id = pg_temp.test_id(51)), 'Vendedor A ve su comisión');
select pg_temp.comprobar((select count(*) = 0 from public.comisiones_actividad_comercial), 'Vendedor A no puede usar la proyección de gestión');
select pg_temp.comprobar((select count(id) = 0 from public.referidos where id in (pg_temp.test_id(21), pg_temp.test_id(22))), 'La ficha compartida no otorga acceso de referidor');
select set_config('request.jwt.claim.sub', pg_temp.test_id(4)::text, true);
select pg_temp.comprobar((select count(*) = 2 from public.ventas where cliente_id = pg_temp.test_id(31)), 'Vendedor B ve actividad propia');
select pg_temp.comprobar((select count(*) = 0 from public.ventas where vendedor_id = pg_temp.test_id(11)), 'Vendedor B no ve ventas del A');
select pg_temp.comprobar((select count(id) = 0 from public.comisiones where venta_id = pg_temp.test_id(51)), 'Vendedor B no lee la comisión del A');

select set_config('request.jwt.claim.sub', pg_temp.test_id(5)::text, true);
select pg_temp.comprobar((select array_agg(id) = array[pg_temp.test_id(21)] from public.referidos), 'Referidor A aislado');
select pg_temp.comprobar((select count(*) = 0 from public.ventas where cliente_id = pg_temp.test_id(31)), 'Referidor A no hereda todas las ventas de su ficha');
select set_config('request.jwt.claim.sub', pg_temp.test_id(6)::text, true);
select pg_temp.comprobar((select array_agg(id) = array[pg_temp.test_id(22)] from public.referidos), 'Referidor B aislado');

select set_config('request.jwt.claim.sub', pg_temp.test_id(7)::text, true);
select pg_temp.comprobar((select count(*) = 0 from public.perfiles), 'Perfil inactivo');
select pg_temp.comprobar((select count(*) = 0 from public.ventas where cliente_id = pg_temp.test_id(31)), 'Perfil inactivo sin acceso comercial');
select pg_temp.comprobar((select count(*) = 0 from public.vendedores_actividad_comercial), 'Perfil inactivo sin proyecciones de gestión');
do $$
declare
  actor integer;
begin
  foreach actor in array array[3, 5, 7] loop
    perform set_config('request.jwt.claim.sub', pg_temp.test_id(actor)::text, true);
    begin
      perform pg_temp.crear_venta(11, 64);
      raise exception 'Perfil % sin permiso creó una venta', actor;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.buscar_clientes_para_venta('Cliente');
      raise exception 'Perfil % sin permiso buscó clientes', actor;
    exception when insufficient_privilege then null;
    end;
  end loop;
end;
$$;

reset role;
do $$
begin
  begin
    update public.ventas set creado_por_user_id = pg_temp.test_id(1) where id = pg_temp.test_id(51);
    raise exception 'El escritor de backend pudo editar autoría';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.ventas set vendedor_id = pg_temp.test_id(12) where id = pg_temp.test_id(51);
    raise exception 'El escritor de backend pudo reasignar una venta con comisión';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role service_role;
select set_config('request.jwt.claim.sub', '', true);
with venta_actualizada as (
  update public.ventas
  set estado = 'confirmada'
  where manual_idempotency_key = pg_temp.test_id(62) and estado = 'pendiente'
  returning estado, creado_por_user_id, vendedor_id
)
select pg_temp.comprobar(
  (select estado = 'confirmada'
      and creado_por_user_id = pg_temp.test_id(2)
      and vendedor_id = pg_temp.test_id(12)
   from venta_actualizada),
  'service_role puede confirmar la venta conservando autor y vendedor'
);
reset role;

rollback;
