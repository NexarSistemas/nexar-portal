import { resolveStaffAccess } from './api.js';
import { normalizeEmail } from './contracts.js';

export const minimumPasswordLength = 8;
export const invalidPasswordLink = 'El enlace es inválido, venció o ya se usó. Solicitá uno nuevo desde el ingreso.';
export const recoveryNotice = 'Si podemos procesar la solicitud, vas a recibir un correo para establecer tu contraseña.';

export function passwordPageUrl(loginUrl) {
  const url = new URL('../contrasena/', loginUrl);
  if (url.protocol !== 'https:') throw new Error('La recuperación requiere una conexión HTTPS.');
  return url.href;
}

export async function requestOperatorPassword(client, email, loginUrl) {
  const redirectTo = passwordPageUrl(loginUrl);
  try {
    await client.auth.resetPasswordForEmail(normalizeEmail(email), { redirectTo });
  } catch {
    // Keep the response independent of account existence and provider errors.
  }
  return recoveryNotice;
}

export function readPasswordLink(url) {
  const { hash, searchParams } = new URL(url);
  const params = new URLSearchParams(hash.slice(1));
  if ([params, searchParams].some((part) =>
    ['error', 'error_code', 'error_description'].some((key) => part.has(key)),
  )) return null;
  const type = params.get('type');
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  return (type === 'invite' || type === 'recovery') && accessToken && refreshToken
    ? accessToken
    : null;
}

export async function authorizePasswordLink(client, accessToken) {
  if (!accessToken) throw new Error(invalidPasswordLink);
  const { data, error } = await client.auth.getSession();
  if (error || data.session?.access_token !== accessToken) throw new Error(invalidPasswordLink);
  const { data: verified, error: verificationError } = await client.auth.getUser();
  if (verificationError || verified.user?.id !== data.session.user.id) {
    throw new Error(invalidPasswordLink);
  }
  await resolveStaffAccess(client, verified.user.id);
  return verified.user.id;
}

export async function updateOperatorPassword(client, userId, password, confirmation) {
  if (password.length < minimumPasswordLength) {
    throw new Error('La contraseña debe tener al menos 8 caracteres.');
  }
  if (password !== confirmation) throw new Error('Las contraseñas no coinciden.');
  const { data, error } = await client.auth.getUser();
  if (error || data.user?.id !== userId) throw new Error(invalidPasswordLink);
  await resolveStaffAccess(client, userId);
  const { error: updateError } = await client.auth.updateUser({ password });
  if (updateError?.code === 'same_password') throw new Error('Elegí una contraseña distinta de la actual.');
  if (updateError?.code === 'weak_password') throw new Error('Elegí una contraseña más segura.');
  if (updateError) throw new Error('No pudimos guardar la contraseña. Intentá nuevamente.');
}