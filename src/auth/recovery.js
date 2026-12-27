export const invalidRecovery = 'El enlace venció, ya se usó o es inválido. Solicitá uno nuevo.';
export const minimumPasswordLength = 8;

export function recoveryCallback(href) {
  const url = new URL(href);
  const hash = new URLSearchParams(url.hash.slice(1));
  const params = url.searchParams;
  const type = hash.get('type') ?? params.get('type');
  const hasError = [hash, params].some((part) => ['error', 'error_code', 'error_description'].some((key) => part.has(key)));
  if (type !== 'recovery' && !params.has('recovery') && !hasError) return null;
  const access_token = hash.get('access_token');
  const refresh_token = hash.get('refresh_token');
  const tokenHash = hash.get('token_hash') ?? params.get('token_hash');
  const credentials = hasError || type !== 'recovery' ? null
    : tokenHash ? { tokenHash } : access_token && refresh_token ? { access_token, refresh_token } : null;
  url.hash = '';
  url.search = '';
  return { credentials, cleanUrl: url.href };
}

export async function requestRecovery(client, email, href) {
  const redirectTo = new URL(href);
  redirectTo.hash = '';
  redirectTo.search = '?recovery=1';
  try {
    await client.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectTo.href });
  } catch {
    // Same response for all addresses and provider outcomes.
  }
  return 'Si podemos procesar la solicitud, vas a recibir un enlace para cambiar tu contraseña.';
}

export async function authorizeRecovery(client, credentials) {
  if (!credentials) throw new Error(invalidRecovery);
  let recoveryUserId;
  const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') recoveryUserId = session?.user?.id;
  });
  try {
    // El enlace implícito ya fue verificado por Auth antes de redirigir.
    // verifyOtp verifica el token de un solo uso y emite PASSWORD_RECOVERY.
    const { data, error } = credentials.tokenHash
      ? await client.auth.verifyOtp({ token_hash: credentials.tokenHash, type: 'recovery' })
      : await client.auth.setSession(credentials);
    const userId = data?.session?.user?.id;
    if (error || !userId || (credentials.tokenHash && recoveryUserId !== userId)) throw new Error(invalidRecovery);
  } finally {
    subscription.unsubscribe();
  }
}

export async function updateRecoveryPassword(client, password, confirmation) {
  if (password.length < minimumPasswordLength) throw new Error('La contraseña debe tener al menos 8 caracteres.');
  if (password !== confirmation) throw new Error('Las contraseñas no coinciden.');
  let result;
  try {
    result = await client.auth.updateUser({ password });
  } catch {
    throw new Error('No pudimos guardar la contraseña. Intentá nuevamente.');
  }
  if (result.error?.code === 'same_password') throw new Error('Elegí una contraseña distinta de la actual.');
  if (result.error?.code === 'weak_password') throw new Error('Elegí una contraseña más segura.');
  if (result.error) throw new Error('No pudimos guardar la contraseña. Intentá nuevamente.');
}
