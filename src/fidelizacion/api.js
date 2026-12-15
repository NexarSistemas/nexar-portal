import { normalizeEmail, parseStaffMemberships } from './contracts.js';

const AUTH_ERROR = 'No pudimos iniciar sesión. Verificá tus datos e intentá nuevamente.';
const READ_ERROR = 'No pudimos cargar la información. Intentá nuevamente.';
const ACTION_ERROR = 'No pudimos completar la acción. Intentá nuevamente.';

export async function signInFidelizacion(client, email, password) {
  const { data, error } = await client.auth.signInWithPassword({
    email: normalizeEmail(email),
    password,
  });
  if (error || !data?.user) throw new Error(AUTH_ERROR);
  return data.user;
}

export async function signUpFidelizacion(client, email, password, emailRedirectTo) {
  const credentials = {
    email: normalizeEmail(email),
    password,
  };
  if (emailRedirectTo) credentials.options = { emailRedirectTo };

  const { data, error } = await client.auth.signUp(credentials);
  if (error || !data?.user) {
    throw new Error('No pudimos crear la cuenta. Revisá tus datos e intentá nuevamente.');
  }
  return {
    user: data.user,
    session: data.session ?? null,
    confirmationRequired: !data.session,
  };
}

export async function getSessionUser(client) {
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(READ_ERROR);
  return data.session?.user ?? null;
}

export async function signOutFidelizacion(client) {
  const { error } = await client.auth.signOut();
  if (error) throw new Error('No pudimos cerrar la sesión. Intentá nuevamente.');
}

export async function resolveStaffMemberships(client, userId) {
  const rows = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client
      .from('fidelizacion_staff')
      .select('rol,tenant:fidelizacion_tenants!inner(id,nombre,activo,public_qr_code,logo_url,color_primario)')
      .eq('user_id', userId)
      .eq('activo', true)
      .eq('tenant.activo', true)
      .order('tenant_id')
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(READ_ERROR);
    rows.push(...data);
    if (data.length < pageSize) return parseStaffMemberships(rows);
  }
}

export async function searchAccount(client, email) {
  const normalized = normalizeEmail(email);
  if (!normalized) throw new Error('Ingresá un email válido.');
  const { data, error } = await client.rpc('fidelizacion_buscar_cuenta_staff', {
    p_email: normalized,
  });
  if (error) throw new Error(READ_ERROR);
  return data?.[0] ?? null;
}

export async function listCustomers(client, tenantId, search, offset, limit = 20, accountId = null) {
  const { data, error } = await client.rpc('fidelizacion_listar_clientes_staff', {
    p_tenant_id: tenantId, p_busqueda: search.trim(), p_limite: limit, p_offset: offset, p_account_id: accountId,
  });
  if (error) throw new Error(READ_ERROR);
  return data ?? [];
}

export async function listPendingOperations(client, tenantId, accountId) {
  const { data, error } = await client
    .from('fidelizacion_operations')
    .select('id,tipo,estado,puntos,expires_at,created_at,reward_nombre')
    .eq('tenant_id', tenantId)
    .eq('account_id', accountId)
    .in('estado', ['pending_customer', 'pending_staff'])
    .order('created_at', { ascending: false });
  if (error) throw new Error(READ_ERROR);
  return data ?? [];
}

export async function createEarn(client, { tenantId, accountId, points, idempotencyKey }) {
  const { data, error } = await client.rpc('fidelizacion_crear_earn', {
    p_tenant_id: tenantId,
    p_account_id: accountId,
    p_puntos: points,
    p_idempotency_key: idempotencyKey,
    p_expires_at: null,
  });
  if (error) throw new Error(ACTION_ERROR);
  return data?.[0] ?? null;
}

export async function confirmRedeem(client, tenantId, operationId) {
  const { data, error } = await client.rpc('fidelizacion_confirmar_redeem', {
    p_tenant_id: tenantId,
    p_operation_id: operationId,
  });
  if (error) throw new Error(ACTION_ERROR);
  return data?.[0] ?? null;
}

export async function cancelRedeem(client, tenantId, operationId) {
  const { data, error } = await client.rpc('fidelizacion_cancelar_redeem', {
    p_tenant_id: tenantId,
    p_operation_id: operationId,
  });
  if (error) throw new Error(ACTION_ERROR);
  return data?.[0] ?? null;
}

export async function listCheckIns(client, tenantId) {
  const { data, error } = await client.rpc('fidelizacion_listar_check_in_staff', { p_tenant_id: tenantId });
  if (error) throw new Error(READ_ERROR);
  return data ?? [];
}

export async function loadBusinessSummary(client, tenantId) {
  const { data, error } = await client.rpc('fidelizacion_resumen_admin', { p_tenant_id: tenantId });
  if (error || !data || !Array.isArray(data.recompensas)) throw new Error(READ_ERROR);
  return data;
}

export async function listCommerceQueue(client, tenantId) {
  if (!tenantId) throw new Error(READ_ERROR);
  const { data, error } = await client.from('fidelizacion_operations')
    .select('account_id,id,tipo,estado,puntos,reward_nombre,expires_at')
    .eq('tenant_id', tenantId)
    .in('estado', ['pending_customer', 'pending_staff'])
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    .order('created_at', { ascending: false })
    .limit(12);
  if (error) throw new Error(READ_ERROR);
  return data ?? [];
}
