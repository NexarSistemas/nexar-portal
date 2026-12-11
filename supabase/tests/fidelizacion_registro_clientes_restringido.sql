\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, aud, role) values
  ('59000000-0000-4000-8000-000000000001', 'demo-nuevo@example.invalid', 'authenticated', 'authenticated'),
  ('59000000-0000-4000-8000-000000000002', 'demo-activo@example.invalid', 'authenticated', 'authenticated'),
  ('59000000-0000-4000-8000-000000000003', 'demo-inactivo@example.invalid', 'authenticated', 'authenticated'),
  ('59000000-0000-4000-8000-000000000004', 'demo-operador@example.invalid', 'authenticated', 'authenticated');

insert into public.fidelizacion_tenants (id, slug, nombre, public_qr_code, configuracion) values
  ('59000000-0000-4000-8000-000000000011', 'demo-normal', 'Comercio normal', repeat('N', 32), '{}'),
  ('59000000-0000-4000-8000-000000000012', 'demo-comun', 'Demo común', repeat('D', 32), '{"registro_clientes_restringido":false}'),
  ('59000000-0000-4000-8000-000000000013', 'demo-restringida', 'Demo restringida', repeat('R', 32), '{"registro_clientes_restringido":true}'),
  ('59000000-0000-4000-8000-000000000014', 'demo-vecina', 'Otra demo restringida', repeat('V', 32), '{"registro_clientes_restringido":true}');

insert into public.fidelizacion_accounts (id, tenant_id, user_id, activo) values
  ('59000000-0000-4000-8000-000000000021', '59000000-0000-4000-8000-000000000013', '59000000-0000-4000-8000-000000000002', true),
  ('59000000-0000-4000-8000-000000000022', '59000000-0000-4000-8000-000000000013', '59000000-0000-4000-8000-000000000003', false),
  ('59000000-0000-4000-8000-000000000023', '59000000-0000-4000-8000-000000000014', '59000000-0000-4000-8000-000000000001', true);

insert into public.fidelizacion_staff (tenant_id, user_id, rol)
values ('59000000-0000-4000-8000-000000000013', '59000000-0000-4000-8000-000000000004', 'operador');

insert into public.fidelizacion_rewards (id, tenant_id, nombre, puntos_requeridos)
values ('59000000-0000-4000-8000-000000000031', '59000000-0000-4000-8000-000000000013', 'Premio demo', 40);

select set_config('request.jwt.claims', '{"sub":"59000000-0000-4000-8000-000000000001"}', true);
set local role authenticated;
do $$
declare
  v_normal record;
  v_comun record;
  v_intento uuid;
begin
  select * into strict v_normal from public.fidelizacion_registrar_cuenta_cliente(repeat('N', 32));
  select * into strict v_comun from public.fidelizacion_registrar_check_in(
    repeat('D', 32), (select intento_id from public.fidelizacion_emitir_intento_check_in())
  );
  if v_normal.tenant_id is distinct from '59000000-0000-4000-8000-000000000011'::uuid
    or v_comun.tenant_id is distinct from '59000000-0000-4000-8000-000000000012'::uuid
    or v_normal.account_id is null or v_comun.account_id is null
    or v_normal.account_id = v_comun.account_id then
    raise exception 'Las altas abiertas deben resolver cuentas de sus propios comercios.';
  end if;

  begin
    perform public.fidelizacion_registrar_cuenta_cliente(repeat('R', 32));
    raise exception 'El QR restringido aceptó una cuenta asociada solo a otros comercios.';
  exception when insufficient_privilege then null;
  end;

  select intento_id into strict v_intento from public.fidelizacion_emitir_intento_check_in();
  begin
    perform public.fidelizacion_registrar_check_in(repeat('R', 32), v_intento);
    raise exception 'El check-in restringido creó una cuenta nueva.';
  exception when insufficient_privilege then null;
  end;

  if (select account_id from public.fidelizacion_registrar_check_in(repeat('D', 32), v_intento))
    is distinct from v_comun.account_id then
    raise exception 'El rechazo consumió el intento o cambió la cuenta asociada al demo común.';
  end if;
end $$;

select set_config('request.jwt.claims', '{"sub":"59000000-0000-4000-8000-000000000003"}', true);
do $$
begin
  begin
    perform public.fidelizacion_registrar_cuenta_cliente(repeat('R', 32));
    raise exception 'El QR aceptó una cuenta inactiva.';
  exception when sqlstate '55000' then null;
  end;
  begin
    perform public.fidelizacion_registrar_check_in(
      repeat('R', 32), (select intento_id from public.fidelizacion_emitir_intento_check_in())
    );
    raise exception 'El check-in aceptó una cuenta inactiva.';
  exception when sqlstate '55000' then null;
  end;
end $$;

select set_config('request.jwt.claims', '{"sub":"59000000-0000-4000-8000-000000000004"}', true);
select set_config('fixture.demo_earn', operation_id::text, true)
from public.fidelizacion_crear_earn('59000000-0000-4000-8000-000000000021', 100, 'demo-restringida-earn');

select set_config('request.jwt.claims', '{"sub":"59000000-0000-4000-8000-000000000002"}', true);
do $$
declare
  v_cuenta constant uuid := '59000000-0000-4000-8000-000000000021';
  v_tenant constant uuid := '59000000-0000-4000-8000-000000000013';
  v_qr constant text := repeat('R', 32);
  v_registro record;
  v_check_in record;
  v_reintento record;
  v_intento uuid;
  v_canje uuid;
begin
  select * into strict v_registro from public.fidelizacion_registrar_cuenta_cliente(v_qr);
  select intento_id into strict v_intento from public.fidelizacion_emitir_intento_check_in();
  select * into strict v_check_in from public.fidelizacion_registrar_check_in(v_qr, v_intento);
  select * into strict v_reintento from public.fidelizacion_registrar_check_in(v_qr, v_intento);

  if v_registro.account_id is distinct from v_cuenta or v_registro.tenant_id is distinct from v_tenant
    or v_check_in.account_id is distinct from v_cuenta or v_check_in.tenant_id is distinct from v_tenant
    or v_check_in.expires_at is distinct from v_check_in.created_at + interval '5 minutes'
    or v_check_in is distinct from v_reintento then
    raise exception 'La asociación o el check-in de la cuenta preasociada cambió el contrato.';
  end if;

  if (select saldo from public.fidelizacion_confirmar_earn(v_qr, current_setting('fixture.demo_earn')::uuid))
    is distinct from 100::numeric then
    raise exception 'La cuenta preasociada no recibió la acreditación.';
  end if;

  select operation_id into strict v_canje
  from public.fidelizacion_crear_redeem('59000000-0000-4000-8000-000000000031', 'demo-restringida-canje');

  if (select estado from public.fidelizacion_escanear_redeem(v_qr, v_canje)) is distinct from 'pending_staff' then
    raise exception 'La cuenta preasociada no pudo presentar el canje.';
  end if;
  perform set_config('fixture.demo_canje', v_canje::text, true);
end $$;

select set_config('request.jwt.claims', '{"sub":"59000000-0000-4000-8000-000000000004"}', true);
do $$
begin
  if (select saldo from public.fidelizacion_confirmar_redeem(current_setting('fixture.demo_canje')::uuid))
    is distinct from 60::numeric then
    raise exception 'El operador no pudo confirmar el canje de la cuenta preasociada.';
  end if;
end $$;
reset role;

do $$
begin
  if (select count(*) from public.fidelizacion_accounts
      where tenant_id = '59000000-0000-4000-8000-000000000013') <> 2
    or (select activo from public.fidelizacion_accounts where id = '59000000-0000-4000-8000-000000000022')
      is distinct from false then
    raise exception 'La demo restringida creó o reactivó una cuenta.';
  end if;
end $$;

rollback;
