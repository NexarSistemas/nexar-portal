# Panel comercial de Nexar Fidelización Negocios

La ruta `/fidelizacion/operador/` conserva el ingreso de staff. El administrador entra a Inicio y accede a Operaciones, Clientes, Recompensas y Configuración. El operador entra a Operaciones y puede consultar Clientes. El rol proviene de una única membresía activa del comercio en Supabase. Las recompensas y las operaciones mantienen los RPC y permisos existentes.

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

Configuración actualiza el nombre visible, la paleta de MagicPath o el logo. La app transforma PNG, JPEG y WebP a PNG de hasta 512 px por lado y 1 MiB. La función Edge valida la sesión con Auth, exige una membresía activa y única como administrador y comprueba el formato y dimensiones del PNG antes de guardarlo. La operación SQL vuelve a comprobar el comercio y el rol. Se conserva la identidad técnica del comercio, su slug, QR y asociaciones.

Se reutiliza el bucket público `fidelizacion-logos` y los campos `nombre`, `logo_url` y `color_primario` que consume Android. Las escrituras del panel quedan bajo `negocios/<tenant>/<archivo>.png` y pasan por la función Edge. Una URL nueva por logo evita servir una imagen anterior de caché. Los objetos anteriores se conservan si una app todavía los tiene en caché.

## Validación en Lab

Aplicar la migración solo en un Lab aislado y servir allí `fidelizacion-identidad-negocios`. La función usa las credenciales del entorno Edge. Si el runtime resuelve Supabase a través de un host interno, configurar `FIDELIZACION_STORAGE_PUBLIC_URL` con el origen público HTTPS del mismo Lab para generar los enlaces de Android. Ejecutar `supabase/validation/20261211015109_fidelizacion_negocios_panel.sql` y luego `supabase/tests/fidelizacion_negocios_panel.sql` en el Lab. La prueba usa datos sintéticos y termina con `ROLLBACK`.
