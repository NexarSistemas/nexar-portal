-- Verificación de solo lectura en un entorno donde la migración ya esté aplicada.
select
  (select is_nullable = 'YES' and data_type = 'uuid'
   from information_schema.columns
   where table_schema = 'public' and table_name = 'ventas' and column_name = 'creado_por_user_id') as autor_nullable,
  exists (
    select 1 from pg_trigger
    where tgrelid = 'public.ventas'::regclass
      and tgname = 'ventas_proteger_identidad' and tgenabled = 'O'
  ) as trigger_activo,
  not exists (
    select 1
    from unnest(array['public.ventas', 'public.venta_items']) as tablas(tabla)
    where has_any_column_privilege('authenticated', tabla, 'INSERT,UPDATE')
      or has_table_privilege('authenticated', tabla, 'DELETE')
  ) as escrituras_directas_cerradas,
  has_function_privilege('authenticated', 'public.crear_venta_manual(uuid,uuid,timestamptz,text,jsonb,uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.crear_venta_manual(uuid,uuid,timestamptz,text,jsonb,uuid)', 'EXECUTE') as rpc_solo_autenticados,
  not has_table_privilege('anon', 'public.vendedores_actividad_comercial', 'SELECT')
    and not has_table_privilege('anon', 'public.comisiones_actividad_comercial', 'SELECT') as proyecciones_sin_anon;

-- Devolver nombres y roles sin imprimir las expresiones de políticas legacy.
select tablename, policyname, cmd, roles
from pg_policies
where schemaname = 'public'
  and tablename in ('perfiles', 'vendedores', 'referidos', 'ventas', 'venta_items', 'comisiones')
order by tablename, policyname;
