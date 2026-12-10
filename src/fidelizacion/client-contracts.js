export const QR_CODE_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export function normalizeQrCode(value) {
  const code = String(value ?? '').trim();
  return QR_CODE_PATTERN.test(code) ? code : null;
}

export function qrCodeFromLocation(location) {
  const url = new URL(location.href);
  const queryCode = normalizeQrCode(url.searchParams.get('qr') ?? url.searchParams.get('code'));
  if (queryCode) return queryCode;
  const match = url.pathname.match(/\/q\/([A-Za-z0-9_-]{32})\/?$/);
  return normalizeQrCode(match?.[1]);
}

export function urlWithoutQr(href) {
  const url = new URL(href);
  url.searchParams.delete('qr');
  url.searchParams.delete('code');
  return url;
}

export function normalizeRpcRow(data) {
  if (Array.isArray(data)) return data[0] ?? null;
  return data && typeof data === 'object' ? data : null;
}

export function normalizeClientAccounts(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((account) => {
    const tenant = Array.isArray(account.tenant) ? account.tenant[0] : account.tenant;
    if (!account?.id || !account?.tenant_id || !tenant?.activo || !tenant?.nombre) return [];
    return [{
      id: account.id,
      tenantId: account.tenant_id,
      tenantName: tenant.nombre,
    }];
  });
}

export function createQrContext(qrCode, tenantId) {
  return qrCode && tenantId ? { qrCode, tenantId } : null;
}

export function activeQrCode(qrContext, account) {
  return qrContext?.tenantId === account?.tenantId ? qrContext.qrCode : null;
}

export function reconcileQrState(qrContext, account, pendingEarns = []) {
  if (activeQrCode(qrContext, account)) return { qrContext, pendingEarns };
  return { qrContext: null, pendingEarns: [] };
}

export function isExpired(operation, now = new Date()) {
  return Boolean(operation?.expires_at && new Date(operation.expires_at) <= now);
}

export function pendingRedeems(operations, now = new Date()) {
  return (Array.isArray(operations) ? operations : []).filter((operation) => (
    operation?.tipo === 'redeem'
    && ['pending_customer', 'pending_staff'].includes(operation.estado)
    && !isExpired(operation, now)
  ));
}

export function availableRedeemPoints(confirmedBalance, operations, now = new Date()) {
  const reserved = pendingRedeems(operations, now).reduce((total, operation) => (
    total + Math.max(0, Number(operation.puntos) || 0)
  ), 0);
  return Math.max(0, (Number(confirmedBalance) || 0) - reserved);
}

export function clientOperationText(operation) {
  if (operation?.tipo !== 'redeem') return '';
  if (operation.estado === 'pending_customer') return 'Escaneá el QR del comercio para continuar.';
  if (operation.estado === 'pending_staff') return 'El comercio debe confirmar el canje.';
  return '';
}

export function createAttemptStore(createKey) {
  const attempts = new Map();
  return {
    get(signature) {
      if (!attempts.has(signature)) attempts.set(signature, createKey());
      return attempts.get(signature);
    },
    clear(signature) { attempts.delete(signature); },
    clearAll() { attempts.clear(); },
  };
}

export function redeemRewardName(operation) {
  return operation?.reward_nombre || 'Canje de recompensa · nombre no registrado';
}
