\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, aud, role) values
  ('61000000-0000-4000-8000-000000000001', 'cliente-perfil@example.invalid', 'authenticated', 'authenticated'),
  ('61000000-0000-4000-8000-000000000002', 'operador-perfil@example.invalid', 'authenticated', 'authenticated'),
  ('61000000-0000-4000-8000-000000000003', 'otro-perfil@example.invalid', 'authenticated', 'authenticated');

insert into public.fidelizacion_tenants (id, slug, nombre) values
  ('61000000-0000-4000-8000-000000000011', 'perfil-a', 'Perfil A'),
  ('61000000-0000-4000-8000-000000000012', 'perfil-b', 'Perfil B');

insert into public.fidelizacion_staff (tenant_id, user_id, rol) values
  ('61000000-0000-4000-8000-000000000011', '61000000-0000-4000-8000-000000000002', 'operador');

insert into public.fidelizacion_accounts (id, tenant_id, user_id) values
  ('61000000-0000-4000-8000-000000000021', '61000000-0000-4000-8000-000000000011', '61000000-0000-4000-8000-000000000001'),
  ('61000000-0000-4000-8000-000000000022', '61000000-0000-4000-8000-000000000012', '61000000-0000-4000-8000-000000000001');

insert into public.fidelizacion_operations
  (id, tenant_id, account_id, tipo, puntos, estado, confirmed_at, idempotency_key) values
  ('61000000-0000-4000-8000-000000000031', '61000000-0000-4000-8000-000000000011',
   '61000000-0000-4000-8000-000000000021', 'earn', 100, 'confirmed', now(), 'perfil-earn');

insert into public.fidelizacion_point_movements (tenant_id, account_id, tipo, puntos, operation_id) values
  ('61000000-0000-4000-8000-000000000011', '61000000-0000-4000-8000-000000000021',
   'earn', 100, '61000000-0000-4000-8000-000000000031');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"61000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$
declare
  cliente uuid := auth.uid();
  ajeno uuid := '61000000-0000-4000-8000-000000000003';
begin
  if exists (select 1 from public.fidelizacion_perfiles_cliente) then
    raise exception 'El cliente existente ya tiene un perfil inesperado';
  end if;
  perform public.fidelizacion_guardar_perfil_cliente(cliente, 'Ana', 'Pérez', 'Ani', '12345678');
  if not exists (select 1 from public.fidelizacion_perfiles_cliente where alias = 'Ani' and dni = '12345678') then
    raise exception 'El titular no puede consultar su perfil';
  end if;

  insert into public.fidelizacion_perfiles_cliente (user_id, nombre, apellido)
  values (cliente, 'Inicial', 'Registro') on conflict (user_id) do nothing;
  if not exists (select 1 from public.fidelizacion_perfiles_cliente where nombre = 'Ana') then
    raise exception 'La inicialización sobrescribió un perfil existente';
  end if;

  begin
    perform public.fidelizacion_guardar_perfil_cliente(cliente, ' ', 'Pérez', null, null);
    raise exception 'Se aceptó un nombre vacío';
  exception when check_violation then null;
  end;
  begin
    perform public.fidelizacion_guardar_perfil_cliente(cliente, 'Ana', null, null, null);
    raise exception 'Se aceptó un apellido nulo';
  exception when not_null_violation then null;
  end;
  begin
    perform public.fidelizacion_guardar_perfil_cliente(cliente, 'Ana', 'Pérez', null, '12.345.678');
    raise exception 'Se aceptó un DNI sin normalizar';
  exception when check_violation then null;
  end;
  begin
    perform public.fidelizacion_guardar_perfil_cliente(ajeno, 'Otra', 'Persona', null, null);
    raise exception 'Se creó un perfil para una identidad ajena';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.fidelizacion_perfiles_cliente set user_id = ajeno where user_id = cliente;
    raise exception 'Se pudo cambiar el titular';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.fidelizacion_perfiles_cliente where user_id = cliente;
    raise exception 'El cliente tiene privilegio DELETE';
  exception when insufficient_privilege then null;
  end;

  perform public.fidelizacion_guardar_perfil_cliente(cliente, 'Ana', 'Pérez', null, null);
  if (select count(*) from public.fidelizacion_perfiles_cliente) <> 1
    or not exists (select 1 from public.fidelizacion_perfiles_cliente where alias is null and dni is null)
    or (select count(*) from public.fidelizacion_accounts where user_id = cliente) <> 2
    or (select sum(puntos) from public.fidelizacion_point_movements) is distinct from 100::bigint then
    raise exception 'El perfil duplicó filas, no borró opcionales o alteró datos de fidelización';
  end if;

  perform public.fidelizacion_guardar_perfil_cliente(cliente, 'Ana', 'Pérez', null, '12345678');
end $$;

select set_config('request.jwt.claims', '{"sub":"61000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.fidelizacion_listar_clientes_staff('', 20, 0)) <> 1 then
    raise exception 'El operador no puede seguir consultando su comercio';
  end if;
  if exists (select dni from public.fidelizacion_perfiles_cliente) then
    raise exception 'El operador puede consultar un perfil ajeno';
  end if;
  update public.fidelizacion_perfiles_cliente set dni = null;
  if found then raise exception 'El operador editó un DNI ajeno'; end if;
  begin
    perform public.fidelizacion_guardar_perfil_cliente(
      '61000000-0000-4000-8000-000000000001', 'Otra', 'Persona', null, null
    );
    raise exception 'El operador actualizó un perfil ajeno por RPC';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claims', '{"sub":"61000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$
begin
  perform public.fidelizacion_guardar_perfil_cliente(auth.uid(), 'Otro', 'Cliente', null, null);
  if (select count(*) from public.fidelizacion_perfiles_cliente) <> 1
    or exists (select dni from public.fidelizacion_perfiles_cliente where dni is not null) then
    raise exception 'Otro cliente puede consultar datos ajenos';
  end if;
end $$;

reset role;
do $$
begin
  if has_any_column_privilege('anon', 'public.fidelizacion_perfiles_cliente', 'select')
    or has_any_column_privilege('service_role', 'public.fidelizacion_perfiles_cliente', 'select')
    or has_function_privilege('anon', 'public.fidelizacion_guardar_perfil_cliente(uuid,text,text,text,text)', 'execute')
    or has_function_privilege('service_role', 'public.fidelizacion_guardar_perfil_cliente(uuid,text,text,text,text)', 'execute') then
    raise exception 'Se otorgaron privilegios innecesarios sobre el perfil';
  end if;
end $$;

rollback;
