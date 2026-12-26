begin;

alter table public.perfiles
  drop constraint perfiles_rol_check,
  drop constraint perfiles_rol_vendedor_id_check,
  add constraint perfiles_rol_check
    check (rol in ('admin', 'admin_comercial', 'vendedor', 'referidor')),
  add constraint perfiles_rol_vendedor_id_check
    check (rol in ('admin', 'admin_comercial') or vendedor_id is not null);

alter policy perfiles_select_propio on public.perfiles
  using (user_id = (select auth.uid()) and activo);

create function app_private.gestiona_actividad_comercial()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.perfiles
    where user_id = (select auth.uid())
      and activo
      and rol in ('admin', 'admin_comercial')
  );
$$;

create function app_private.referidor_actual_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select vendedor_id from public.perfiles
  where user_id = (select auth.uid()) and rol = 'referidor' and activo;
$$;

revoke all on function app_private.gestiona_actividad_comercial(),
  app_private.referidor_actual_id() from public, anon;
grant execute on function app_private.gestiona_actividad_comercial(),
  app_private.referidor_actual_id() to authenticated;

-- Estas proyecciones usan los permisos del dueño y acotan las columnas de
-- las tablas legacy. Toda fila exige perfil de gestión activo.
create view public.vendedores_actividad_comercial with (security_barrier = true) as
  select id, codigo_vendedor, email
  from public.vendedores
  where (select app_private.gestiona_actividad_comercial());
create view public.comisiones_actividad_comercial with (security_barrier = true) as
  select id, venta_id, codigo_vendedor, tipo, producto, monto, estado, created_at, paid_at
  from public.comisiones
  where (select app_private.gestiona_actividad_comercial());

revoke all on public.vendedores_actividad_comercial, public.comisiones_actividad_comercial
  from public, anon, authenticated;
grant select on public.vendedores_actividad_comercial, public.comisiones_actividad_comercial to authenticated;

-- El vendedor consulta sus propias comisiones y el detalle canónico.
grant select (id, venta_id) on public.comisiones to authenticated;

alter table public.referidos enable row level security;
grant select (id, vendedor_id, nombre_contacto, estado, protegido_hasta, created_at, updated_at)
  on public.referidos to authenticated;
create policy referidos_gestion_comercial_select on public.referidos for select to authenticated
  using ((select app_private.gestiona_actividad_comercial()));
create policy referidos_select_propios on public.referidos for select to authenticated
  using (vendedor_id = (select app_private.referidor_actual_id()));

-- El catálogo de esta aplicación se usa para preparar el alta comercial.
alter policy productos_select_autenticado on public.productos
  using ((select app_private.gestiona_actividad_comercial()));
alter policy planes_select_autenticado on public.planes
  using ((select app_private.gestiona_actividad_comercial()));
alter policy precios_select_autenticado on public.precios
  using ((select app_private.gestiona_actividad_comercial()));

create policy ventas_gestion_comercial_select on public.ventas for select to authenticated
  using ((select app_private.gestiona_actividad_comercial()));
create policy venta_items_gestion_comercial_select on public.venta_items for select to authenticated
  using ((select app_private.gestiona_actividad_comercial()));

create function app_private.buscar_clientes_para_venta(p_busqueda text)
returns table (id uuid, nombre_completo text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_busqueda text := pg_catalog.lower(pg_catalog.btrim(p_busqueda));
begin
  if not app_private.gestiona_actividad_comercial() then
    raise exception using errcode = '42501', message = 'El perfil no puede buscar clientes para una venta.';
  end if;
  if v_busqueda is null or pg_catalog.char_length(v_busqueda) not between 3 and 120 then
    return;
  end if;

  return query
  select c.id, c.nombre_completo
  from public.clientes c
  where pg_catalog.strpos(pg_catalog.lower(c.nombre_completo), v_busqueda) > 0
    or pg_catalog.lower(c.email) = v_busqueda
    or pg_catalog.lower(c.numero_documento) = v_busqueda
  order by c.nombre_completo, c.id
  limit 25;
end;
$$;

create function public.buscar_clientes_para_venta(p_busqueda text)
returns table (id uuid, nombre_completo text)
language sql stable security invoker set search_path = ''
as $$ select * from app_private.buscar_clientes_para_venta(p_busqueda); $$;

revoke all on function app_private.buscar_clientes_para_venta(text),
  public.buscar_clientes_para_venta(text) from public, anon;
grant execute on function app_private.buscar_clientes_para_venta(text),
  public.buscar_clientes_para_venta(text) to authenticated;

alter table public.ventas add column creado_por_user_id uuid;

comment on column public.ventas.creado_por_user_id is
  'UUID de Auth capturado al insertar. Se conserva aunque se elimine la cuenta. NULL cuando no hay autor autenticado conocido.';

create function app_private.proteger_identidad_de_venta()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.creado_por_user_id := auth.uid();
  elsif new.creado_por_user_id is distinct from old.creado_por_user_id
     or new.vendedor_id is distinct from old.vendedor_id then
    raise exception using errcode = '42501', message = 'La autoría y la atribución de una venta son inmutables.';
  end if;
  return new;
end;
$$;

revoke all on function app_private.proteger_identidad_de_venta() from public, anon, authenticated;
create trigger ventas_proteger_identidad
  before insert or update on public.ventas for each row
  execute function app_private.proteger_identidad_de_venta();

-- El navegador crea ventas por la RPC y no dispone de una vía directa
-- para eludir las validaciones, los snapshots o una futura auditoría de edición.
revoke insert, update, delete on public.ventas, public.venta_items from public, anon, authenticated;


create function app_private.crear_venta_manual(
  p_cliente_id uuid,
  p_vendedor_id uuid,
  p_fecha_venta timestamptz,
  p_moneda text,
  p_items jsonb,
  p_idempotency_key uuid
)
returns public.ventas
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_venta public.ventas;
  v_item jsonb;
  v_producto public.productos;
  v_plan public.planes;
  v_precio public.precios;
  v_cantidad numeric(12,3);
  v_importe_item numeric(14,2);
  v_total numeric(14,2) := 0;
  v_items_resueltos jsonb := '[]'::jsonb;
  v_moneda text := pg_catalog.upper(pg_catalog.btrim(p_moneda));
begin
  if auth.uid() is null then
    raise exception using errcode = '28000', message = 'Se requiere una sesión autenticada.';
  end if;
  if not app_private.gestiona_actividad_comercial() then
    raise exception using errcode = '42501', message = 'El perfil no tiene acceso administrativo.';
  end if;
  if p_cliente_id is null or p_fecha_venta is null or p_idempotency_key is null then
    raise exception using errcode = '22023', message = 'Cliente, fecha e idempotency_key son obligatorios.';
  end if;
  if v_moneda is null or v_moneda !~ '^[A-Z]{3}$' then
    raise exception using errcode = '22023', message = 'La moneda debe usar un código ISO de tres letras.';
  end if;
  if p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array' or pg_catalog.jsonb_array_length(p_items) = 0 then
    raise exception using errcode = '22023', message = 'La venta requiere al menos un ítem.';
  end if;

  select * into v_venta from public.ventas where manual_idempotency_key = p_idempotency_key;
  if found then
    if v_venta.creado_por_user_id = auth.uid()
       or (v_venta.creado_por_user_id is null and app_private.es_admin()) then
      return v_venta;
    end if;
    raise exception using errcode = '23505', message = 'La clave de idempotencia ya está en uso.';
  end if;

  perform 1 from public.clientes where id = p_cliente_id;
  if not found then
    raise exception using errcode = '23503', message = 'El cliente seleccionado no existe.';
  end if;
  if p_vendedor_id is not null then
    perform 1 from public.vendedores where id = p_vendedor_id;
    if not found then
      raise exception using errcode = '23503', message = 'El vendedor seleccionado no existe.';
    end if;
  end if;

  for v_item in select value from pg_catalog.jsonb_array_elements(p_items)
  loop
    if pg_catalog.jsonb_typeof(v_item) <> 'object'
      or nullif(v_item ->> 'producto_id', '') is null
      or nullif(v_item ->> 'plan_id', '') is null
      or pg_catalog.jsonb_typeof(v_item -> 'cantidad') <> 'number'
    then
      raise exception using errcode = '22023', message = 'Cada ítem requiere producto, plan y cantidad.';
    end if;

    v_cantidad := (v_item ->> 'cantidad')::numeric(12,3);
    if v_cantidad <= 0 then
      raise exception using errcode = '22023', message = 'La cantidad de cada ítem debe ser mayor a cero.';
    end if;

    select * into v_producto
    from public.productos
    where id = (v_item ->> 'producto_id')::uuid and activo;
    if not found then
      raise exception using errcode = '23503', message = 'El producto seleccionado no existe o no está activo.';
    end if;

    select * into v_plan
    from public.planes
    where id = (v_item ->> 'plan_id')::uuid
      and producto_id = v_producto.id
      and activo;
    if not found then
      raise exception using errcode = '23503', message = 'El plan seleccionado no existe, no corresponde al producto o no está activo.';
    end if;

    select * into v_precio
    from public.precios
    where plan_id = v_plan.id
      and moneda = v_moneda
      and estado = 'activo'
      and vigente_desde <= p_fecha_venta
      and (vigente_hasta is null or vigente_hasta > p_fecha_venta)
    order by vigente_desde desc
    limit 1;
    if not found then
      raise exception using errcode = '22023', message = 'No hay un precio vigente para el plan y moneda seleccionados.';
    end if;

    v_importe_item := v_cantidad * v_precio.importe;
    v_total := v_total + v_importe_item;
    v_items_resueltos := v_items_resueltos || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'producto_id', v_producto.id,
      'plan_id', v_plan.id,
      'precio_id', v_precio.id,
      'descripcion', v_producto.nombre || ' · ' || v_plan.nombre,
      'producto_nombre', v_producto.nombre,
      'plan_nombre', v_plan.nombre,
      'cantidad', v_cantidad,
      'precio_unitario', v_precio.importe,
      'importe_total', v_importe_item
    ));
  end loop;

  insert into public.ventas (cliente_id, vendedor_id, fecha_venta, moneda, estado, importe_total, manual_idempotency_key)
  values (p_cliente_id, p_vendedor_id, p_fecha_venta, v_moneda, 'pendiente', v_total, p_idempotency_key)
  returning * into v_venta;

  for v_item in select value from pg_catalog.jsonb_array_elements(v_items_resueltos)
  loop
    insert into public.venta_items (
      venta_id, producto_id, plan_id, precio_id, descripcion, producto_nombre, plan_nombre, cantidad, precio_unitario, importe_total
    ) values (
      v_venta.id, (v_item ->> 'producto_id')::uuid, (v_item ->> 'plan_id')::uuid, (v_item ->> 'precio_id')::uuid,
      v_item ->> 'descripcion', v_item ->> 'producto_nombre', v_item ->> 'plan_nombre',
      (v_item ->> 'cantidad')::numeric(12,3), (v_item ->> 'precio_unitario')::numeric(14,2), (v_item ->> 'importe_total')::numeric(14,2)
    );
  end loop;

  return v_venta;
exception when unique_violation then
  select * into v_venta from public.ventas where manual_idempotency_key = p_idempotency_key;
  if found then
    if v_venta.creado_por_user_id = auth.uid()
       or (v_venta.creado_por_user_id is null and app_private.es_admin()) then
      return v_venta;
    end if;
    raise exception using errcode = '23505', message = 'La clave de idempotencia ya está en uso.';
  end if;
  raise;
end;
$$;

create or replace function public.crear_venta_manual(
  p_cliente_id uuid,
  p_vendedor_id uuid,
  p_fecha_venta timestamptz,
  p_moneda text,
  p_items jsonb,
  p_idempotency_key uuid
)
returns public.ventas
language sql security invoker set search_path = ''
as $$
  select app_private.crear_venta_manual(
    p_cliente_id, p_vendedor_id, p_fecha_venta, p_moneda, p_items, p_idempotency_key
  );
$$;

revoke all on function app_private.crear_venta_manual(uuid, uuid, timestamptz, text, jsonb, uuid),
  public.crear_venta_manual(uuid, uuid, timestamptz, text, jsonb, uuid) from public, anon;
grant execute on function app_private.crear_venta_manual(uuid, uuid, timestamptz, text, jsonb, uuid),
  public.crear_venta_manual(uuid, uuid, timestamptz, text, jsonb, uuid) to authenticated;

commit;
