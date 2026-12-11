\set ON_ERROR_STOP on
begin;

create function pg_temp.negocio_id(n integer) returns uuid language sql immutable as $$
  select ('58200000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
create function pg_temp.negocio_login(n integer) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.negocio_id(n))::text, true)
$$;
create function pg_temp.negocio_debe_fallar(sentencia text, esperado text default '42501')
returns void language plpgsql as $$
begin
  execute sentencia;
  raise exception 'Se esperaba el rechazo de %', sentencia;
exception when others then
  if sqlstate <> esperado then raise; end if;
end $$;

insert into auth.users (id, email, aud, role)
select pg_temp.negocio_id(n), 'negocios-' || n || '@example.invalid', 'authenticated', 'authenticated'
from generate_series(1, 10) n;

insert into public.fidelizacion_tenants (id, slug, nombre, color_primario)
values (pg_temp.negocio_id(11), 'negocios-a', 'Negocio A', '#285849'),
       (pg_temp.negocio_id(12), 'negocios-b', 'Negocio B', '#285849');
insert into public.fidelizacion_staff (tenant_id, user_id, rol, activo)
values (pg_temp.negocio_id(11), pg_temp.negocio_id(1), 'admin', true),
       (pg_temp.negocio_id(11), pg_temp.negocio_id(2), 'operador', true),
       (pg_temp.negocio_id(12), pg_temp.negocio_id(3), 'admin', true),
       (pg_temp.negocio_id(11), pg_temp.negocio_id(7), 'admin', false),
       (pg_temp.negocio_id(11), pg_temp.negocio_id(8), 'admin', true),
       (pg_temp.negocio_id(12), pg_temp.negocio_id(8), 'operador', true);

insert into public.fidelizacion_accounts (id, tenant_id, user_id)
select pg_temp.negocio_id(cuenta), pg_temp.negocio_id(tenant), pg_temp.negocio_id(usuario)
from (values (21,11,4), (22,11,5), (23,11,9), (24,12,6)) as cuentas(cuenta,tenant,usuario);

insert into public.fidelizacion_rewards (id, tenant_id, nombre, puntos_requeridos, activa)
values (pg_temp.negocio_id(31), pg_temp.negocio_id(11), 'Premio renombrado', 10, false),
       (pg_temp.negocio_id(32), pg_temp.negocio_id(11), 'Premio B', 10, true),
       (pg_temp.negocio_id(33), pg_temp.negocio_id(12), 'Premio externo', 10, true);

with periodo as (
  select (((now() at time zone 'America/Argentina/Buenos_Aires')::date - 29)::timestamp
          at time zone 'America/Argentina/Buenos_Aires') as inicio
), operaciones(clave, tenant, cuenta, tipo, premio, estado, fecha, snapshot) as (
  values
    ('inicio', 11, 21, 'earn', null, 'confirmed', interval '0 seconds', null),
    ('mismo-dia', 11, 21, 'redeem', 31, 'confirmed', interval '12 hours', 'Premio original'),
    ('otro-dia', 11, 21, 'redeem', 32, 'confirmed', interval '24 hours', null),
    ('cliente-un-dia', 11, 22, 'earn', null, 'confirmed', interval '3 days', null),
    ('anterior', 11, 23, 'earn', null, 'confirmed', interval '-1 second', null),
    ('pendiente', 11, 23, 'redeem', 31, 'pending_staff', null, 'Pendiente'),
    ('cancelada', 11, 23, 'redeem', 31, 'cancelled', null, 'Cancelada'),
    ('vencida', 11, 23, 'redeem', 31, 'expired', null, 'Vencida'),
    ('externa', 12, 24, 'redeem', 33, 'confirmed', interval '3 days', 'Externa')
), insertadas as (
  insert into public.fidelizacion_operations
    (tenant_id, account_id, tipo, puntos, reward_id, estado, confirmed_at, created_at, idempotency_key, reward_nombre)
  select pg_temp.negocio_id(tenant), pg_temp.negocio_id(cuenta), tipo, 10, pg_temp.negocio_id(premio),
    estado, inicio + fecha, inicio - interval '1 day', clave, snapshot
  from operaciones cross join periodo
  returning *
)
insert into public.fidelizacion_point_movements (tenant_id, account_id, tipo, puntos, fecha, operation_id)
select tenant_id, account_id, tipo, puntos_movimiento, confirmed_at, id
from insertadas where estado = 'confirmed';

set local role anon;
select pg_temp.negocio_debe_fallar('select public.fidelizacion_resumen_admin()');
reset role;

set local role authenticated;
do $$
declare
  n integer;
  resumen jsonb;
begin
  foreach n in array array[2,4,7,8] loop
    perform pg_temp.negocio_login(n);
    perform pg_temp.negocio_debe_fallar('select public.fidelizacion_resumen_admin()');
  end loop;
  perform pg_temp.negocio_login(1);
  resumen := public.fidelizacion_resumen_admin();
  if (resumen->>'clientes_activos', resumen->>'clientes_recurrentes', resumen->>'canjes_confirmados')
    is distinct from ('2','1','2')
    or jsonb_array_length(resumen->'recompensas') <> 2
    or not (resumen->'recompensas' @> '[{"nombre":"Premio original","puesto":1,"cantidad":1},{"nombre":"Premio B","puesto":1,"cantidad":1}]')
  then raise exception 'Resumen inesperado para el comercio A: %', resumen;
  end if;
  perform pg_temp.negocio_debe_fallar('select public.fidelizacion_guardar_identidad_negocios(null,null,null,null,null)');
  perform pg_temp.negocio_debe_fallar('update public.fidelizacion_tenants set nombre = ''Directo''');
  perform pg_temp.negocio_login(3);
  resumen := public.fidelizacion_resumen_admin();
  if (resumen->>'clientes_activos', resumen->>'clientes_recurrentes', resumen->>'canjes_confirmados')
    is distinct from ('1','0','1')
    or not (resumen->'recompensas' @> '[{"nombre":"Externa","puesto":1}]')
  then raise exception 'Resumen inesperado para el comercio B: %', resumen;
  end if;
end $$;
reset role;

create temporary table identidad_original as
select id, slug, public_qr_code from public.fidelizacion_tenants where id = pg_temp.negocio_id(11);
set local role service_role;
select pg_temp.negocio_debe_fallar($q$select public.fidelizacion_guardar_identidad_negocios(
  pg_temp.negocio_id(2), pg_temp.negocio_id(11), 'Operador', '#183e34', null)$q$);
select pg_temp.negocio_debe_fallar($q$select public.fidelizacion_guardar_identidad_negocios(
  pg_temp.negocio_id(1), pg_temp.negocio_id(12), 'Cruzado', '#183e34', null)$q$);
select pg_temp.negocio_debe_fallar($q$select public.fidelizacion_guardar_identidad_negocios(
  pg_temp.negocio_id(1), pg_temp.negocio_id(11), 'Inválido', '#fff', null)$q$, '22023');
select pg_temp.negocio_debe_fallar($q$select public.fidelizacion_guardar_identidad_negocios(
  pg_temp.negocio_id(1), pg_temp.negocio_id(11), 'Inválido', null, 'https://example.invalid/otro.svg')$q$, '22023');
select public.fidelizacion_guardar_identidad_negocios(
  pg_temp.negocio_id(1), pg_temp.negocio_id(11), ' Nombre visible ', '#684a36', null);
reset role;

do $$
begin
  if not exists (
    select 1 from public.fidelizacion_tenants t join identidad_original i using (id, slug, public_qr_code)
    where t.nombre = 'Nombre visible' and t.color_primario = '#684a36'
  ) then raise exception 'La personalización alteró datos fuera de la identidad visible'; end if;
end $$;

rollback;
