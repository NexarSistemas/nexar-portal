-- Inspección de solo lectura. Las pruebas funcionales usan fixtures locales.
select tablename, policyname, roles, cmd, qual
from pg_catalog.pg_policies
where schemaname = 'public' and tablename in (
  'fidelizacion_accounts', 'fidelizacion_staff', 'fidelizacion_rewards',
  'fidelizacion_operations', 'fidelizacion_point_movements', 'fidelizacion_redemptions'
)
order by tablename, policyname;

select
  not pg_catalog.has_table_privilege('authenticated', 'public.fidelizacion_rewards', 'INSERT') as sin_insert_directo,
  not pg_catalog.has_table_privilege('authenticated', 'public.fidelizacion_rewards', 'UPDATE') as sin_update_directo,
  not pg_catalog.has_table_privilege('authenticated', 'public.fidelizacion_rewards', 'DELETE') as sin_delete_directo,
  not pg_catalog.has_column_privilege('authenticated', 'public.fidelizacion_operations', 'idempotency_key', 'SELECT') as sin_clave_interna,
  pg_catalog.has_column_privilege('authenticated', 'public.fidelizacion_operations', 'reward_nombre', 'SELECT') as permite_leer_nombre_reservado,
  pg_catalog.has_column_privilege('authenticated', 'public.fidelizacion_operations', 'puntos_movimiento', 'SELECT') as permite_relacion_historial;

select n.nspname as esquema, p.proname, p.prosecdef, p.proconfig,
  pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') as ejecutable_anon,
  pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') as ejecutable_authenticated
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'app_private')
  and p.proname in (
    'fidelizacion_tenant_admin', 'fidelizacion_listar_recompensas_admin',
    'fidelizacion_guardar_recompensa_admin', 'fidelizacion_cambiar_estado_recompensa_admin',
    'fidelizacion_crear_redeem'
  )
order by p.proname, n.nspname;
