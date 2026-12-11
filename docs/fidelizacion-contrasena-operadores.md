# Contraseña web de operadores de Nexar Fidelización

En el proyecto de Supabase de Nexar, agregar esta entrada exacta a **Authentication → URL Configuration → Redirect URLs** antes de habilitar el flujo en el portal publicado:

    https://portal.nexarsistemas.com.ar/fidelizacion/contrasena/

Conservar el Site URL, el callback de Android y las demás entradas existentes. Mantener la plantilla compartida de invitación y recuperación con el enlace de verificación de Supabase (`{{ .ConfirmationURL }}`). El Portal usa el flujo implícito del SDK web. Si se usa una plantilla exclusiva para Portal, también admite `#type=invite&token_hash={{ .TokenHash }}` o `#type=recovery&token_hash={{ .TokenHash }}` en la URL de contraseña. El formulario requiere un enlace válido de uno de esos dos tipos y usa una sesión aislada en memoria.

## Alta de un operador

1. Usar una identidad de Supabase Auth destinada al operador. Para dirigir la invitación a la pantalla de contraseña, enviarla desde un contexto administrativo confiable mediante `inviteUserByEmail(email, { redirectTo })`, con la URL exacta de arriba. Las claves privilegiadas se usan exclusivamente en ese contexto.
2. Asignar la identidad al comercio activo con el procedimiento de staff existente antes de que abra el enlace. El mismo control de acceso del panel se verifica al abrir la pantalla y antes de guardar.
3. El administrador u operador abre el correo, establece y confirma una contraseña e ingresa de nuevo desde el login. Supabase aplica la política del proyecto y el Portal exige al menos ocho caracteres.
4. Si la invitación se envió desde el Dashboard sin redirección específica, el operador acepta la invitación y luego solicita un enlace desde **Olvidé mi contraseña** en `/fidelizacion/login/`. La recuperación también sirve para cuentas invitadas que ya confirmaron su correo y aún no tienen contraseña, o para pedir un enlace nuevo si el anterior venció o fue usado.

La solicitud responde con el mismo mensaje independientemente del resultado de Auth. El acceso se comprueba con la identidad y la membresía existentes. La contraseña pertenece a la identidad compartida de Supabase Auth.
