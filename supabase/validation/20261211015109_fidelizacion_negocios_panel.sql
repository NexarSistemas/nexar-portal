-- Comprobación de solo lectura después de instalar la migración.
select
  has_function_privilege('authenticated', 'public.fidelizacion_resumen_admin()', 'EXECUTE') as resumen_autenticado,
  not has_function_privilege('anon', 'public.fidelizacion_resumen_admin()', 'EXECUTE') as resumen_sin_anon,
  not has_function_privilege('authenticated',
    'public.fidelizacion_guardar_identidad_negocios(uuid,uuid,text,text,text)', 'EXECUTE') as escritura_solo_servidor,
  has_function_privilege('service_role',
    'public.fidelizacion_guardar_identidad_negocios(uuid,uuid,text,text,text)', 'EXECUTE') as funcion_edge_habilitable,
  exists (
    select 1 from storage.buckets
    where id = 'fidelizacion-logos' and public and file_size_limit = 1048576
      and allowed_mime_types = array['image/png']
  ) as bucket_compatible,
  to_regclass('public.fidelizacion_operations_confirmadas_tenant_fecha_idx') is not null as indice_del_periodo;
