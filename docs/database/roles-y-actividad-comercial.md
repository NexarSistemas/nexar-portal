# Roles, actividad comercial y autoría de ventas

El perfil activo de Supabase Auth concede permisos por `auth.uid()`. La ficha
comercial se vincula por `perfiles.vendedor_id`. En una venta,
`creado_por_user_id` registra al operador autenticado y `vendedor_id` registra
la atribución comercial. El alta reutiliza la firma de `crear_venta_manual`, los
snapshots, la transacción y la clave de idempotencia existentes.

| Operación web | Administrador Nexar | Administrador comercial | Vendedor | Referidor |
| --- | --- | --- | --- | --- |
| Perfiles, catálogo administrativo, Clientes y Pagos | Permisos existentes | Perfil propio y catálogo para ventas | Perfil propio y clientes de sus ventas | Perfil propio |
| Consultar vendedores | Gestión | Código y email de las fichas | Ficha propia según permisos existentes | Sin acceso |
| Consultar ventas e ítems | Todas | Todas, con detalle comercial | Propias por `ventas.vendedor_id` | Sin vínculo canónico a ventas |
| Crear venta manual | Cualquier ficha existente o sin atribución | Cualquier ficha existente, incluida la propia, o sin atribución | Sin acceso | Sin acceso |
| Consultar referidos | Todos | Todos | Sin acceso | Propios por `referidos.vendedor_id` |
| Consultar comisiones | Todas | Todas, con proyección comercial | Propias por `comisiones.vendedor_id` | Sin vínculo canónico a comisiones |
| Editar datos de contacto de una ficha | Contrato existente | Pendiente de operación validada | Ficha propia, según permisos existentes | Sin acceso |
| Editar ventas, gestionar referidos, liquidar comisiones | Pendiente de operaciones validadas en este Portal | Pendiente de operaciones validadas en este Portal | Sin acceso | Sin acceso |

La búsqueda comercial para ventas exige un término de 3 a 120 caracteres y
devuelve hasta 25 coincidencias con UUID y nombre. Permite búsqueda parcial por
nombre y exacta por email o documento. Los roles comerciales de gestión leen
vendedores y comisiones mediante proyecciones con control de perfil activo y
columnas explícitas. Alias bancarios y claves de licencia quedan fuera de esas
proyecciones. Las consultas de referidos exponen datos de seguimiento acotados.

## Compatibilidad y habilitación

- Conservar el perfil administrativo existente. Una futura alta autorizada
  enlazará la nueva identidad comercial a la ficha existente por UUID desde
  `perfiles`. Verificar ambos accesos y dependencias antes de desvincular el
  perfil administrativo de la ficha.
- La autoría histórica sigue nula. Capturar el UUID sin FK permite conservarlo
  si se elimina la identidad de Auth. Las inserciones de servicio sin sesión
  conservan autor nulo. El reintento de un alta autenticada solo devuelve la
  operación al mismo autor. El rol general conserva la recuperación de
  claves históricas que carecen de autor.
- La Data API autenticada pierde la escritura directa sobre ventas e ítems.
  Validar los consumidores de esos permisos antes de activar el cambio. La
  atribución queda fija después del alta, incluso en ventas pendientes. Una
  corrección futura requerirá una operación transaccional explícita para
  proteger las relaciones con pagos y comisiones.
- El portal público sigue consumiendo Auth y RLS para vendedores y conserva
  funciones Netlify de compatibilidad. `portal-login-vendedor` envía la
  cabecera compartida al consultar vendedores y mantiene dependencias en el
  registro de sesiones. Las funciones de cambio de contraseña y edición
  consultan sesiones con acceso de servidor. Recuperación utiliza su tabla
  propia. El alcance de consumidores externos sigue pendiente de verificar
  antes de rotar la credencial o retirar políticas. [Plan de retiro](https://github.com/NexarSistemas/nexarsistemas.github.io/blob/main/docs/retiro-legacy-vendedores.md)
- La actividad del referidor se limita a sus referidos y al estado registrado.
  Atribuir ventas a un referido concreto requiere una relación de conversión
  verificable. Compartir una ficha comercial no concede los permisos del otro rol.

## Auditoría de futuras ediciones

Las operaciones futuras deben derivar el actor de Auth, bloquear la venta y
validar estado y relaciones antes de editar. Incorporar el tipo de entidad
`sale` en el contrato existente de `admin_audit_log` y persistir en la misma
transacción la venta, actor, motivo, valores anterior y nuevo y clave de
idempotencia. La edición no queda habilitada por esta migración.

## Validación

Ejecutar la [matriz de autorización](../../supabase/tests/roles_comerciales_y_autoria_ventas.sql)
en una instancia PostgreSQL aislada con el esquema comercial previo. Usa
identidades sintéticas de Postgres, simula el contexto de Auth y termina con
`ROLLBACK`. Ejecutar también la
[consulta de catálogo](../../supabase/validation/20261226230000_roles_comerciales_y_autoria_ventas.sql)
y las pruebas y build del Portal. Queda pendiente validar sesiones reales,
Data API y consumidores en un entorno de integración autorizado antes de
habilitar los roles en producción.
