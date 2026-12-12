# Supermercado Demo restringido

Usar una identidad Auth de prueba por cliente y un comercio separado por demo.
La restricción aplica al registro por QR y al check-in. Solo el booleano JSON
`true` activa la regla. Las cuentas activas preasociadas conservan sus
operaciones habituales. Las cuentas inactivas conservan el rechazo `55000`;
las identidades sin cuenta en el comercio reciben `42501`.

## Apertura

1. Con la migración de registro revisada y aplicada en el entorno autorizado,
   acordar con el responsable la fecha y hora de inicio y la fecha y hora de
   cierre siete días después, con zona horaria explícita.
2. Desde un contexto administrativo autorizado, crear el comercio con nombre
   **Supermercado Demo**, slug único, `activo = false` y
   `configuracion = '{"registro_clientes_restringido": true}'::jsonb`. Guardar
   su UUID y usar el QR público generado por la base para ese UUID.
3. En el mismo aprovisionamiento, asociar en `fidelizacion_accounts` el UUID del
   comercio y los UUID de Auth verificados de los clientes demo. Confirmar
   `activo = true` en cada cuenta autorizada. Aprovisionar la membresía del
   operador en `fidelizacion_staff` y al menos una recompensa activa del demo.
4. Activar el comercio por UUID cuando esté listo. Verificar con las cuentas
   de prueba asociación, acreditación, canje y check-in. Confirmar que una
   identidad de prueba ajena recibe el rechazo antes de compartir el QR.

## Cierre manual al séptimo día

Con la migración de suspensión manual disponible en el entorno autorizado,
ejecutar desde el servidor con el rol `service_role`
`public.fidelizacion_suspender_comercio(p_tenant_id)`, pasando el UUID guardado.
El RPC desactiva el comercio y cancela sus reservas de canje pendientes en
una transacción. Conserva los movimientos y operaciones confirmadas. Registrar
la hora del cierre y el número de reservas canceladas, verificar
`activo = false` y comprobar que el QR dejó de admitir registro y check-in.
El responsable ejecuta el cierre en la fecha acordada.
