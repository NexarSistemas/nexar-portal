# Panel comercial de Nexar Fidelización Negocios

La ruta `/fidelizacion/operador/` conserva el ingreso de staff. Si hay una sola sucursal habilitada, el panel abre directamente. Con varias, pide elegir una y deja cambiarla desde la cabecera con la misma sesión. Cada sucursal corresponde a un tenant existente y aplica el rol de la membresía activa. El administrador entra a Inicio y accede a Operaciones, Clientes, Recompensas y Configuración. El operador entra a Operaciones y puede consultar Clientes.

Al cambiar, el panel vuelve a consultar las membresías y descarta el cliente seleccionado, las búsquedas, las solicitudes visibles, los indicadores, el QR, los diálogos y el intento local de acreditación. Las respuestas tardías quedan fuera de la nueva vista. Una solicitud que ya llegó al servidor sigue el flujo de su sucursal de origen. Los RPC del panel verifican el tenant, la membresía y el rol, y comprueban que el recurso pertenezca al tenant solicitado. Cada sucursal conserva su propio saldo, catálogo, movimientos, canjes y QR.

## Cómo se calculan los indicadores

Los últimos 30 días abarcan desde las 00:00 de hace 29 días hasta el instante de la consulta, en `America/Argentina/Buenos_Aires`. PostgreSQL usa `confirmed_at` de las operaciones en estado `confirmed` del comercio, con el reloj del servidor. Incluye acreditaciones y canjes. Los intentos, reservas pendientes y operaciones canceladas o vencidas quedan fuera del cálculo.

| Indicador | Criterio |
| --- | --- |
| Clientes activos | Cuentas distintas con al menos una operación confirmada en el período. |
| Clientes recurrentes | Cuentas con operaciones confirmadas en al menos dos fechas calendario distintas del período. |
| Canjes confirmados | Cantidad de operaciones de canje confirmadas. |
| Recompensas más canjeadas | Canjes confirmados agrupados por ID de recompensa. Se muestran hasta tres puestos distintos, con todos los premios empatados en cada puesto. Dentro de un empate se ordena por nombre e ID. El nombre proviene del último nombre histórico registrado en el período. Si los canjes anteriores no tienen ese dato, se usa el nombre del catálogo. |
| Clientes presentes | Check-ins confirmados que siguen vigentes, con una ventana de cinco minutos y una entrada por cuenta. Se muestra con `VITE_CHECK_IN_QR_ENABLED=true` y se actualiza al volver a la pestaña y cada 30 segundos mientras está visible. Se calcula por separado de la actividad. |

El RPC del resumen devuelve agregados y usa el mismo control de administrador que Recompensas. El QR, los intentos de escaneo y los check-ins expirados no generan registros de visitas para el panel.

## Identidad comercial

Configuración actualiza el nombre visible, la paleta de MagicPath o el logo. La app transforma PNG, JPEG y WebP a PNG de hasta 512 px por lado y 1 MiB. La función Edge valida la sesión con Auth, exige una membresía activa como administrador de la sucursal solicitada y comprueba el formato y dimensiones del PNG antes de guardarlo. La operación SQL vuelve a comprobar el comercio y el rol. Se conserva la identidad técnica del comercio, su slug, QR y asociaciones.

Se reutiliza el bucket público `fidelizacion-logos` y los campos `nombre`, `logo_url` y `color_primario` que consume Android. Las escrituras del panel quedan bajo `negocios/<tenant>/<archivo>.png` y pasan por la función Edge. Una URL nueva por logo evita servir una imagen anterior de caché. Los objetos anteriores se conservan si una app todavía los tiene en caché.

## Validación en Lab

La integración se validó el 14 de diciembre de 2026 sobre Portal `7f17966` en Supabase local `lab-pr66-7f17966`, con fixtures ficticios.

- **JavaScript:** 103 pruebas aprobadas. También pasaron el build de Vite, `git diff --check`, el análisis de sintaxis SQL y PL/pgSQL y `deno check`.
- **SQL, RLS y PostgREST:** la suite `supabase/tests/fidelizacion_multisucursales.sql` terminó con `ROLLBACK`. Pasaron los dos casos PostgREST/B2 de aislamiento, acreditación, reserva, cancelación y canje idempotente. La consulta de validación está en `supabase/validation/20261214234158_fidelizacion_multisucursales.sql`.
- **Edge:** el POST autenticado permitió modificar la identidad de A al administrador y rechazó con 403 al operador de B, al cliente, al staff sin membresía en C y la selección ambigua. Se restauró el nombre de A y se comprobó que B permaneció sin cambios.
- **Portal:** una sesión cambió de administrador en A a operador en B y volvió a A. Un operador de sucursal única ingresó directamente a Operaciones. La búsqueda mostró los saldos correspondientes a cada sucursal.
- **Android:** en Samsung SM-A127M con APK LAB 1.9.5+15 se verificaron cambio de sucursal, saldos, reserva y cancelación. Portal confirmó el canje y Android mostró un movimiento de −10 y saldo final de 5 en A. B conservó saldo 0 e historial vacío.

La cámara leyó físicamente el QR en «Agregar comercio» e identificó A. El gateway registró el check-in con HTTP 200 y la base confirmó la cuenta y sucursal del fixture. En el recorrido del canje, el escaneo se simuló mediante la API del Lab antes de la confirmación en Portal. Las capturas y los informes completos se conservan en el laboratorio local.

## Publicación

Antes de publicar, confirmar la autorización, el proyecto y entorno de destino, el estado de migraciones y la compatibilidad del SQL y la función Edge con el frontend vigente. Obtener y verificar un respaldo recuperable de la base y conservar una referencia al frontend y a la versión Edge actualmente publicados. Comprobar que el despliegue corresponda al commit validado y que los controles requeridos de la PR estén satisfechos.

Verificar el estado de `20261214234158_fidelizacion_multisucursales.sql` y aplicarla solo si está pendiente. Aplicar después `20261215000551_fidelizacion_check_in_staff_stable.sql` si está pendiente, actualizar `fidelizacion-identidad-negocios` y, finalmente, integrar y publicar el frontend. GitHub Pages se publica al integrar en `main`, por lo que SQL y Edge deben estar disponibles antes del merge.

Después de cada etapa, verificar el registro y resultado de la migración, la disponibilidad de la función Edge y la publicación del frontend. Con cuentas autorizadas para el entorno, comprobar inicio de sesión, selección de sucursal, roles y consultas de clientes y saldos. Verificar los contratos de Android y revisar errores de despliegue o de ejecución.

Si la verificación falla, detener las etapas siguientes y conservar las evidencias. Para revertir el frontend, volver a publicar la versión anterior identificada antes del cambio y comprobar su funcionamiento. La ampliación SQL conserva las firmas anteriores y permite ese retorno. Evaluar la compatibilidad antes de restaurar la versión Edge anterior. Una reversión de base de datos o restauración de respaldo requiere evaluar las operaciones posteriores, el riesgo de pérdida de datos y la autorización correspondiente.
