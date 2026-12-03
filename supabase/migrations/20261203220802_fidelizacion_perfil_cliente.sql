-- Perfil personal de Fidelización. La pertenencia al staff no otorga acceso.
begin;

create table public.fidelizacion_perfiles_cliente (
  user_id uuid primary key references auth.users (id) on delete cascade,
  nombre text not null check (
    char_length(nombre) between 1 and 80 and nombre !~ '^[[:space:]]|[[:space:]]$'
  ),
  apellido text not null check (
    char_length(apellido) between 1 and 80 and apellido !~ '^[[:space:]]|[[:space:]]$'
  ),
  alias text check (
    char_length(alias) between 1 and 40 and alias !~ '^[[:space:]]|[[:space:]]$'
  ),
  dni text check (dni ~ '^[0-9]{7,8}$')
);

alter table public.fidelizacion_perfiles_cliente enable row level security;

revoke all on table public.fidelizacion_perfiles_cliente
  from public, anon, authenticated, service_role;
grant select (user_id, nombre, apellido, alias, dni),
  insert (user_id, nombre, apellido, alias, dni),
  update (nombre, apellido, alias, dni)
  on public.fidelizacion_perfiles_cliente to authenticated;

create policy fidelizacion_perfil_cliente_leer_propio
  on public.fidelizacion_perfiles_cliente for select to authenticated
  using (user_id = (select auth.uid()));

create policy fidelizacion_perfil_cliente_insertar_propio
  on public.fidelizacion_perfiles_cliente for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy fidelizacion_perfil_cliente_editar_propio
  on public.fidelizacion_perfiles_cliente for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- El ID esperado evita que una operación iniciada en otra sesión se guarde
-- sobre el usuario actual. RLS aplica a ambas ramas del upsert.
create function public.fidelizacion_guardar_perfil_cliente(
  p_user_id uuid, p_nombre text, p_apellido text, p_alias text, p_dni text
) returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.fidelizacion_perfiles_cliente (user_id, nombre, apellido, alias, dni)
  values (p_user_id, p_nombre, p_apellido, p_alias, p_dni)
  on conflict (user_id) do update
  set nombre = excluded.nombre,
      apellido = excluded.apellido,
      alias = excluded.alias,
      dni = excluded.dni;
$$;

revoke all on function public.fidelizacion_guardar_perfil_cliente(uuid, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.fidelizacion_guardar_perfil_cliente(uuid, text, text, text, text)
  to authenticated;

comment on column public.fidelizacion_perfiles_cliente.dni is
  'Dato opcional declarado por el titular para su perfil personal. No verificado ni usado como credencial o por comercios.';

commit;
