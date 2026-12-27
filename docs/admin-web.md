# Nexar Admin Web

| Módulo | Operaciones disponibles en Portal | Operaciones que siguen en Nexar Admin Flask |
| --- | --- | --- |
| Clientes | Buscar, crear y editar clientes canónicos. Consultar sus ventas, pagos y licencias por vínculos existentes. | Historial consolidado de solicitudes, demos, upgrades y soporte. |
| Ventas | Listar, filtrar, consultar y registrar con `crear_venta_manual`. La ficha de vendedor se elige al crear la venta y la RPC registra al usuario de Auth como autor. | Conciliación y acciones de cumplimiento que realiza el servidor. |
| Licencias | Listado paginado con el grant de lectura de `licencias` y detalle relacionado mediante las RPC por cliente y por venta. | Alta, edición, renovación, revocación, cambios de estado y reset. |
| Pagos | Listado y detalle con la proyección autorizada de `pagos`, incluido su vínculo canónico con la venta. | Ingreso manual, aprobación, rechazo, cambios de estado, conciliación y generación de licencia o comisión. |
| Vendedores y referidos | Proyección `vendedores_actividad_comercial` y lectura de `referidos` con RLS. | Alta, edición, cambios de estado y recuperaciones de vendedor. |
| Comisiones y liquidaciones | Consulta administrativa en `comisiones_actividad_comercial`. Liquidaciones muestra las comisiones con estado `pagada` y su fecha de pago registrada. | Registrar el pago de una comisión y su auditoría. |
| Otros módulos | Indicadores y ventas recientes en Inicio. El catálogo vigente se usa al registrar ventas. | Administración de precios, configuración, actividad, analítica operativa y bandejas de solicitudes. |

Las acciones que siguen en Flask usan servicios de servidor o flujos con efectos de negocio y auditoría. Para trasladarlas hace falta verificar un contrato web que preserve esos efectos, el control de acceso y la trazabilidad.

## Lectura de la bitácora administrativa

«Actividad reciente» en Inicio consulta la Edge Function `admin-audit-log` al pulsar «Consultar bitácora». La función valida el JWT con Supabase Auth y lee el perfil del usuario con su sesión. Solo un perfil activo con rol `admin` llega a la consulta privilegiada. El listado devuelve fecha, administrador registrado, tipo de entidad y acción.

La función acepta `GET` con `page` de 0 a 199 y `limit` de 1 a 50. El valor predeterminado es 10 registros. El orden es descendente por fecha e ID y la respuesta usa `Cache-Control: no-store`. Para habilitarla en un entorno autorizado, mantener la verificación JWT de la plataforma y configurar `ADMIN_AUDIT_ALLOWED_ORIGINS` con los orígenes exactos, separados por comas. La credencial privilegiada se obtiene del entorno de la función. La validación de sesiones reales y CORS del gateway queda pendiente de un entorno aislado.

## Validación de la identidad propietaria

1. Verificar que el correo institucional esté confirmado en Supabase Auth y que su UUID tenga un perfil activo con `rol = 'admin'`. La identidad propietaria puede tener `vendedor_id = null`. Conservar la sesión y el perfil Outlook durante la transición.
2. Validar el ingreso institucional en una sesión limpia. En un entorno aislado, verificar las vistas administrativas, registrar una venta con la ficha comercial maestra y comprobar que la autoría y la atribución comercial corresponden a los IDs respectivos. Confirmar el aislamiento entre dos vendedores a través de la API con sus sesiones.
3. Antes de preparar la desvinculación de Outlook, relevar sus referencias y dependencias de acceso. Conservar el usuario de Auth si lo requiere el historial de autoría. La ficha de vendedor y las relaciones históricas se mantienen por su ID, independientemente del correo usado para el ingreso al Portal.

El Portal acepta `admin` como único rol administrativo. El esquema versionado todavía admite `admin_comercial` y lo reconoce en algunos contratos del servidor. Verificar si hay perfiles activos con ese rol antes de considerar completa la transición. Cualquier cambio en perfiles o accesos de producción requiere una operación expresa.
