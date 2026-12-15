-- Solo lectura. Cada fila debe mostrar disponible, contrato_correcto y permisos_correctos en true.
with contratos(firma, entrada, defaults, resultado) as (
  values
    ('public.fidelizacion_listar_clientes_staff(uuid,text,integer,integer,uuid)',
      array['p_tenant_id','p_busqueda','p_limite','p_offset','p_account_id'], 0, null),
    ('public.fidelizacion_listar_check_in_staff(uuid)', array['p_tenant_id'], 0, null),
    ('public.fidelizacion_listar_recompensas_admin(uuid)', array['p_tenant_id'], 0, null),
    ('public.fidelizacion_guardar_recompensa_admin(uuid,uuid,text,text,bigint)',
      array['p_tenant_id','p_reward_id','p_nombre','p_descripcion','p_puntos'], 0, 'uuid'),
    ('public.fidelizacion_cambiar_estado_recompensa_admin(uuid,uuid,boolean)',
      array['p_tenant_id','p_reward_id','p_activa'], 0, 'uuid'),
    ('public.fidelizacion_resumen_admin(uuid)', array['p_tenant_id'], 0, 'jsonb'),
    ('public.fidelizacion_crear_earn(uuid,uuid,bigint,text,timestamptz)',
      array['p_tenant_id','p_account_id','p_puntos','p_idempotency_key','p_expires_at'], 0, null),
    ('public.fidelizacion_confirmar_redeem(uuid,uuid)', array['p_tenant_id','p_operation_id'], 0, null),
    ('public.fidelizacion_cancelar_redeem(uuid,uuid)', array['p_tenant_id','p_operation_id'], 0, 'TABLE(operation_id uuid, estado text)'),
    -- Contratos de cliente utilizados por la APK publicada.
    ('public.fidelizacion_cancelar_redeem(uuid)', array['p_operation_id'], 0, 'TABLE(operation_id uuid, estado text)'),
    ('public.fidelizacion_registrar_cuenta_cliente(text)', array['p_public_qr_code'], 0, 'TABLE(account_id uuid, tenant_id uuid)'),
    ('public.fidelizacion_obtener_saldo_cliente(uuid)', array['p_account_id'], 0, 'numeric'),
    ('public.fidelizacion_obtener_operaciones_pendientes(uuid)', array['p_account_id'], 0, null),
    ('public.fidelizacion_obtener_earn_pendientes(text)', array['p_public_qr_code'], 0, null),
    ('public.fidelizacion_confirmar_earn(text,uuid)', array['p_public_qr_code','p_operation_id'], 0, null),
    ('public.fidelizacion_crear_redeem(uuid,text,timestamptz)', array['p_reward_id','p_idempotency_key','p_expires_at'], 1, null),
    ('public.fidelizacion_escanear_redeem(text,uuid)', array['p_public_qr_code','p_operation_id'], 0, null),
    ('public.fidelizacion_emitir_intento_check_in()', array[]::text[], 0, null),
    ('public.fidelizacion_registrar_check_in(text,uuid)', array['p_public_qr_code','p_intento_id'], 0, null)
)
select c.firma, p.oid is not null as disponible,
  coalesce(coalesce(p.proargnames[1:p.pronargs], array[]::text[]) = c.entrada
    and p.pronargdefaults = c.defaults
    and (c.resultado is null or pg_get_function_result(p.oid) = c.resultado), false) as contrato_correcto,
  coalesce(not p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('anon', p.oid, 'execute'), false) as permisos_correctos
from contratos c
left join pg_proc p on p.oid = to_regprocedure(c.firma)
order by c.firma;

select coalesce(has_function_privilege('service_role', p.oid, 'execute')
  and not has_function_privilege('authenticated', p.oid, 'execute')
  and not has_function_privilege('anon', p.oid, 'execute'), false) as identidad_solo_servidor
from (select to_regprocedure('public.fidelizacion_guardar_identidad_negocios(uuid,uuid,text,text,text)') as oid) p;

-- Validar después de la migración complementaria de volatilidad.
select coalesce((select p.provolatile = 's' from pg_catalog.pg_proc p where p.oid = pg_catalog.to_regprocedure('app_private.fidelizacion_listar_check_in_staff()')), false) as check_in_sin_argumentos_stable;
