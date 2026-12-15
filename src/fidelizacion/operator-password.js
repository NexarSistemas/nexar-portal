import { resolveStaffMemberships } from './api.js';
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
  const tokenHash = params.get('token_hash');
  if (type !== 'invite' && type !== 'recovery') return null;
  if (!params.has('token_hash') && accessToken && refreshToken) return { type, accessToken, refreshToken };
  return tokenHash && !params.has('access_token') && !params.has('refresh_token') ? { type, tokenHash } : null;
}

export function passwordCallbackUrl(location) {
  const original = new URL(location);
  const fragment = new URLSearchParams(original.hash.slice(1));
  const type = fragment.get('type');
  const expired = [fragment, original.searchParams].some((part) => part.get('error_code') === 'otp_expired');
  if (type !== 'invite' && type !== 'recovery' && !expired) return null;
  const target = new URL('../contrasena/', original);
  const link = readPasswordLink(original);
  if (link) {
    const params = link.tokenHash
      ? { type, token_hash: link.tokenHash }
      : { type, access_token: link.accessToken, refresh_token: link.refreshToken };
    target.hash = new URLSearchParams(params).toString();
  }
  return target.href;
}

export async function authorizePasswordLink(client, link) {
  if (!link) throw new Error(invalidPasswordLink);
  let result;
  let expectedId;
  if (link.tokenHash) {
    result = await client.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });
    expectedId = result.data?.user?.id;
  } else {
    const original = await client.auth.getUser(link.accessToken);
    expectedId = original.data?.user?.id;
    if (original.error || !expectedId) throw new Error(invalidPasswordLink);
    result = await client.auth.refreshSession({ refresh_token: link.refreshToken });
  }
  if (result.error || !expectedId || result.data?.session?.user?.id !== expectedId) {
    throw new Error(invalidPasswordLink);
  }
  const { data: verified, error: verificationError } = await client.auth.getUser();
  if (verificationError || verified.user?.id !== expectedId) {
    throw new Error(invalidPasswordLink);
  }
  await resolveStaffMemberships(client, verified.user.id);
  return verified.user.id;
}

export async function updateOperatorPassword(client, userId, password, confirmation) {
  if (password.length < minimumPasswordLength) {
    throw new Error('La contraseña debe tener al menos 8 caracteres.');
  }
  if (password !== confirmation) throw new Error('Las contraseñas no coinciden.');
  const { data, error } = await client.auth.getUser();
  if (error || data.user?.id !== userId) throw new Error(invalidPasswordLink);
  await resolveStaffMemberships(client, userId);
  const { error: updateError } = await client.auth.updateUser({ password });
  if (updateError?.code === 'same_password') throw new Error('Elegí una contraseña distinta de la actual.');
  if (updateError?.code === 'weak_password') throw new Error('Elegí una contraseña más segura.');
  if (updateError) throw new Error('No pudimos guardar la contraseña. Intentá nuevamente.');
}
