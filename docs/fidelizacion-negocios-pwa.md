# Instalación y actualización de Negocios

Abrí el acceso de Negocios en un navegador compatible y elegí «Instalar aplicación» o «Agregar a pantalla de inicio» desde su menú. La disponibilidad y el nombre de la opción dependen del navegador y del dispositivo. La aplicación requiere conexión para abrirse y operar.

Cuando haya una versión nueva, aparecerá un aviso. Terminá las operaciones antes de elegir «Actualizar ahora»; «Más tarde» permite continuar. El aviso vuelve al regresar a la ventana mientras la versión siga pendiente. La actualización elegida recarga solo la ventana actual; otras ventanas no se recargan automáticamente.

El manifest y el Service Worker abarcan `/fidelizacion/` para incluir las rutas existentes de ingreso y operador. Por eso el navegador también puede controlar las rutas de clientes bajo ese prefijo después de visitar Negocios. El worker no intercepta solicitudes, no usa cachés y no realiza sincronización; clientes, QR, autenticación y operaciones siguen dependiendo de la red. No se registra desde las entradas de clientes ni del portal general.

Se evaluó vite-plugin-pwa: permite registro y actualización con aviso, pero su generación habitual incorpora precache y configuración adicional. Para este caso online-only se utiliza un worker mínimo y un plugin local de Vite que cambia su versión cuando cambia el build, sin agregar dependencias ni almacenamiento.
