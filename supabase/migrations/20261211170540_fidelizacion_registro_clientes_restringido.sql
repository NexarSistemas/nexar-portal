-- La asociación por QR y el check-in comparten este registro interno.
-- CREATE OR REPLACE conserva el propietario y los permisos existentes.

create or replace function app_private.fidelizacion_registrar_cuenta_cliente(
  p_public_qr_code text
)
returns table (
  account_id uuid,
  tenant_id uuid
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_public_qr_code text := pg_catalog.btrim(p_public_qr_code);
  v_tenant_id uuid;
  v_registro_restringido boolean;
  v_account_id uuid;
  v_account_activa boolean;
begin
  if v_user_id is null then
    raise exception using
      errcode = '28000',
      message = 'Se requiere una sesion autenticada.';
  end if;

  if v_public_qr_code is null
    or v_public_qr_code !~ '^[A-Za-z0-9_-]{32}$'
  then
    raise exception using
      errcode = '22023',
      message = 'El codigo QR es invalido.';
  end if;

  -- Serializa la decisión de alta con cambios de configuración y suspensión.
  select t.id, t.configuracion -> 'registro_clientes_restringido' = 'true'::jsonb
    into v_tenant_id, v_registro_restringido
  from public.fidelizacion_tenants t
  where t.public_qr_code = v_public_qr_code
    and t.activo
  for share;

  if v_tenant_id is null then
    raise exception using
      errcode = '42501',
      message = 'El comercio no esta disponible.';
  end if;

  if v_registro_restringido then
    select a.id, a.activo
      into v_account_id, v_account_activa
    from public.fidelizacion_accounts a
    where a.tenant_id = v_tenant_id
      and a.user_id = v_user_id
    for share;

    if not found then
      raise exception using
        errcode = '42501',
        message = 'El comercio tiene el registro de clientes restringido.';
    end if;
  else
    insert into public.fidelizacion_accounts (tenant_id, user_id)
    values (v_tenant_id, v_user_id)
    on conflict on constraint fidelizacion_accounts_tenant_user_key
    do update set user_id = excluded.user_id
    returning id, activo
      into v_account_id, v_account_activa;
  end if;

  if not v_account_activa then
    raise exception using
      errcode = '55000',
      message = 'La cuenta de fidelizacion no esta habilitada.';
  end if;

  return query
  select v_account_id, v_tenant_id;
end;
$$;
