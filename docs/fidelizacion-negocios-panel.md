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

## Validación y publicación

1. En Supabase Lab local con Docker, usar el baseline de Fidelización hasta `20261211170540_fidelizacion_registro_clientes_restringido.sql`. Ejecutar las suites de Fidelización existentes para establecer la línea base.
2. Aplicar `20261214145037_fidelizacion_multisucursales.sql` en Lab. Ejecutar la consulta de solo lectura de `supabase/validation/` con el mismo nombre y las suites `supabase/tests/fidelizacion_*.sql`, incluida `fidelizacion_multisucursales.sql`. La suite nueva usa fixtures sintéticos y termina con `ROLLBACK`.
3. Servir en Lab `fidelizacion-identidad-negocios` y correr `npm run test:e2e:fidelizacion` con las identidades locales del runner. La función usa las credenciales del entorno Edge. Si resuelve Supabase por un host interno, usar `FIDELIZACION_STORAGE_PUBLIC_URL` con el origen HTTPS del mismo Lab. Verificar el selector con un usuario administrador en una sucursal y operador en otra, y comprobar el guardado de identidad en la sucursal permitida.
4. Verificar el acceso de cliente con la APK publicada 1.9.5+15 o repetir en PostgREST sus contratos de cliente usando el Lab. La migración agrega firmas con `p_tenant_id` obligatorio para el panel. Los argumentos y resultados que usa la APK, incluida la cancelación con solo `p_operation_id`, se conservan.

Las pruebas de integración en Lab quedan pendientes de ejecución. Para publicar, con autorización expresa y con esas pruebas aprobadas, aplicar primero la migración SQL, actualizar la función Edge y después publicar el frontend. Este orden permite volver al frontend anterior con la ampliación SQL instalada. La publicación de GitHub Pages se dispara al integrar en `main`.
