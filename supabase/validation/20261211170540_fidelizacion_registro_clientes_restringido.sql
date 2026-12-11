-- Inspección de solo lectura del contrato de registro y check-in.
select p.oid::regprocedure as funcion,
  pg_get_function_arguments(p.oid) as argumentos,
  pg_get_function_result(p.oid) as resultado,
  pg_get_userbyid(p.proowner) as propietario,
  p.prosecdef as security_definer,
  p.proconfig as configuracion,
  has_function_privilege('anon', p.oid, 'execute') as anon_ejecuta,
  has_function_privilege('authenticated', p.oid, 'execute') as cliente_ejecuta,
  case when n.nspname = 'app_private' and p.proname = 'fidelizacion_registrar_cuenta_cliente'
    then strpos(p.prosrc, 'registro_clientes_restringido') > 0
  end as incluye_restriccion
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'app_private')
  and p.proname in ('fidelizacion_registrar_cuenta_cliente', 'fidelizacion_registrar_check_in')
order by 1;
