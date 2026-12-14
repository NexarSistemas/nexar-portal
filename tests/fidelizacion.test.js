import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cancelRedeem,
  confirmRedeem,
  createEarn,
  listCustomers,
  listPendingOperations,
  resolveStaffMemberships,
  searchAccount,
  signInFidelizacion,
} from '../src/fidelizacion/api.js';
import {
  commerceQrUrl,
  createActionLock,
  normalizeEmail,
  operationPresentation,
  panelStateText,
  parseStaffMemberships,
  UnauthorizedStaffError,
} from '../src/fidelizacion/contracts.js';
import {
  createEarnAttemptStore,
  earnFlowNotice,
  runEarnCreation,
  runSuccessfulRefresh,
} from '../src/fidelizacion/earn-flow.js';
import { createCommerceQrImage } from '../src/fidelizacion/qr.js';

const staffQr = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345';
const staffRow = (rol, id, nombre, activo = true) => ({
  rol, tenant: { id, nombre, activo, public_qr_code: staffQr, logo_url: null, color_primario: null },
});

test('normaliza el email y conserva el acceso de un staff con una sola sucursal', () => {
  assert.equal(normalizeEmail('  Operador@Ejemplo.COM '), 'operador@ejemplo.com');
  assert.deepEqual(parseStaffMemberships([staffRow('operador', 'a', 'Comercio demo')]), [{
    role: 'operador', tenantId: 'a', tenantName: 'Comercio demo', tenantQrCode: staffQr,
    tenantLogo: null, tenantColor: null,
  }]);
});

test('conserva el rol por sucursal y omite tenants inactivos y roles ajenos', () => {
  assert.throws(() => parseStaffMemberships([]), UnauthorizedStaffError);
  assert.throws(() => parseStaffMemberships([staffRow('vendedor', 'a', 'A')]), UnauthorizedStaffError);
  const memberships = parseStaffMemberships([
    staffRow('operador', 'b', 'B'), staffRow('admin', 'a', 'A'), staffRow('admin', 'c', 'C', false),
  ]);
  assert.deepEqual(memberships.map(({ tenantId, role }) => [tenantId, role]), [['a', 'admin'], ['b', 'operador']]);
});

test('lista y pagina las membresías propias activas desde Fidelización', async () => {
  const calls = [];
  const firstPage = Array.from({ length: 100 }, (_row, index) => staffRow('admin', `${index}`, `Sucursal ${index}`));
  const query = {
    select(value) { calls.push(['select', value]); return this; },
    eq(field, value) { calls.push(['eq', field, value]); return this; },
    order(field) { calls.push(['order', field]); return this; },
    async range(from, to) {
      calls.push(['range', from, to]);
      return { data: from ? [staffRow('operador', '100', 'Sucursal final')] : firstPage, error: null };
    },
  };
  const client = { from(table) { calls.push(['from', table]); return query; } };
  const memberships = await resolveStaffMemberships(client, 'auth-user-id');
  assert.equal(memberships.length, 101);
  assert.equal(memberships.find(({ tenantId }) => tenantId === '100').role, 'operador');
  assert.deepEqual(calls.filter(([method]) => method === 'range'), [['range', 0, 99], ['range', 100, 199]]);
  assert.equal(calls[0][1], 'fidelizacion_staff');
  assert.equal(calls.some((call) => String(call).includes('perfiles')), false);
  assert.equal(calls.some((call) => String(call).includes('public_qr_code')), true);
  assert.equal(calls.some((call) => call[0] === 'eq' && call[1] === 'user_id' && call[2] === 'auth-user-id'), true);
  assert.ok(calls.some(([method, field, value]) => method === 'eq' && field === 'activo' && value === true));
  assert.ok(calls.some(([method, field, value]) => method === 'eq' && field === 'tenant.activo' && value === true));
});

test('construye el QR estático desde la ruta pública del comercio', () => {
  assert.equal(
    commerceQrUrl('AbCdEfGhIjKlMnOpQrStUvWxYz012345', {
      href: 'https://demo.test/nexar-portal/fidelizacion/operador/',
    }),
    'https://demo.test/nexar-portal/q/AbCdEfGhIjKlMnOpQrStUvWxYz012345',
  );
  assert.equal(commerceQrUrl('qr-inválido', { href: 'https://demo.test/fidelizacion/operador/' }), null);
});

test('genera localmente una imagen QR para el enlace público del comercio', async () => {
  const image = await createCommerceQrImage('https://demo.test/q/AbCdEfGhIjKlMnOpQrStUvWxYz012345');
  assert.match(image, /^data:image\/png;base64,/);
});

test('el login usa Supabase Auth y oculta el error técnico', async () => {
  let credentials;
  const successClient = { auth: { signInWithPassword: async (value) => {
    credentials = value;
    return { data: { user: { id: 'staff-id' } }, error: null };
  } } };
  assert.deepEqual(await signInFidelizacion(successClient, ' Staff@Example.com ', 'secreto'), { id: 'staff-id' });
  assert.deepEqual(credentials, { email: 'staff@example.com', password: 'secreto' });

  const failureClient = { auth: { signInWithPassword: async () => ({
    data: {}, error: { message: 'detalle SQL privado' },
  }) } };
  await assert.rejects(() => signInFidelizacion(failureClient, 'a@b.com', 'x'), {
    message: 'No pudimos iniciar sesión. Verificá tus datos e intentá nuevamente.',
  });
});

test('la búsqueda usa el RPC exacto y muestra el saldo retornado por backend', async () => {
  let call;
  const client = { rpc: async (name, args) => {
    call = { name, args };
    return { data: [{ account_id: 'interno', cliente_email: 'cliente@example.com', saldo: 70 }], error: null };
  } };
  const result = await searchAccount(client, ' Cliente@Example.com ');
  assert.deepEqual(call, {
    name: 'fidelizacion_buscar_cuenta_staff',
    args: { p_email: 'cliente@example.com' },
  });
  assert.equal(result.saldo, 70);
  assert.equal(result.account_id, 'interno');
});

test('la búsqueda representa cliente inexistente sin inventar datos', async () => {
  const client = { rpc: async () => ({ data: [], error: null }) };
  assert.equal(await searchAccount(client, 'nadie@example.com'), null);
});

test('earn envía el tenant explícito y conserva la clave de idempotencia', async () => {
  let call;
  const client = { rpc: async (name, args) => {
    call = { name, args };
    return { data: [{ estado: 'pending_customer' }], error: null };
  } };
  const result = await createEarn(client, { tenantId: 'tenant-id', accountId: 'account-id', points: 180, idempotencyKey: 'attempt-id' });
  assert.deepEqual(call, { name: 'fidelizacion_crear_earn', args: {
    p_tenant_id: 'tenant-id', p_account_id: 'account-id', p_puntos: 180, p_idempotency_key: 'attempt-id', p_expires_at: null,
  } });
  assert.equal(result.estado, 'pending_customer');
});

test('conserva la idempotency key si createEarn tuvo éxito pero falla el refresh', async () => {
  const keys = ['attempt-1', 'attempt-2'];
  const attempts = createEarnAttemptStore(() => keys.shift());
  const signature = 'account-id:180';
  const firstAttempt = attempts.get(signature);
  const calls = [];

  const firstResult = await runEarnCreation({
    create: async () => { calls.push(firstAttempt.key); },
    refresh: () => runSuccessfulRefresh({
      refresh: async () => { throw new Error('lectura temporalmente no disponible'); },
      onSuccess: () => attempts.clear(),
    }),
  });

  assert.deepEqual(firstResult, {
    created: true,
    refreshed: false,
    error: new Error('lectura temporalmente no disponible'),
  });
  assert.equal(attempts.get(signature).key, 'attempt-1');

  const retryAttempt = attempts.get(signature);
  const retryResult = await runEarnCreation({
    create: async () => { calls.push(retryAttempt.key); },
    refresh: () => runSuccessfulRefresh({
      refresh: async () => {},
      onSuccess: () => attempts.clear(),
    }),
  });
  assert.deepEqual(retryResult, { created: true, refreshed: true });
  assert.deepEqual(calls, ['attempt-1', 'attempt-1']);
  assert.match(earnFlowNotice(firstResult).message, /fue creada, pero no se pudo actualizar la vista/i);
  assert.equal(attempts.get(signature).key, 'attempt-2');
});

test('un refresco exitoso posterior invalida el intento earn ambiguo', async () => {
  const keys = ['attempt-1', 'attempt-2'];
  const attempts = createEarnAttemptStore(() => keys.shift());
  const signature = 'account-id:180';
  const firstAttempt = attempts.get(signature);
  const calls = [];

  const firstResult = await runEarnCreation({
    create: async () => { calls.push(firstAttempt.key); },
    refresh: () => runSuccessfulRefresh({
      refresh: async () => { throw new Error('lectura temporalmente no disponible'); },
      onSuccess: () => attempts.clear(),
    }),
  });
  assert.equal(firstResult.created, true);
  assert.equal(firstResult.refreshed, false);
  assert.equal(attempts.get(signature).key, 'attempt-1');

  await runSuccessfulRefresh({
    refresh: async () => {},
    onSuccess: () => attempts.clear(),
  });
  const nextAttempt = attempts.get(signature);
  assert.equal(nextAttempt.key, 'attempt-2');

  await runEarnCreation({
    create: async () => { calls.push(nextAttempt.key); },
    refresh: async () => {},
  });
  assert.deepEqual(calls, ['attempt-1', 'attempt-2']);
});

test('distingue una creación fallida de una creación exitosa con refresh fallido', async () => {
  const creationFailure = await runEarnCreation({
    create: async () => { throw new Error('no creada'); },
    refresh: async () => { throw new Error('no debe ejecutarse'); },
  });
  assert.equal(creationFailure.created, false);
  assert.deepEqual(earnFlowNotice(creationFailure), { type: 'error', message: 'no creada' });

  const refreshFailure = await runEarnCreation({
    create: async () => {},
    refresh: async () => { throw new Error('vista no actualizada'); },
  });
  assert.equal(refreshFailure.created, true);
  assert.equal(refreshFailure.refreshed, false);
  assert.equal(earnFlowNotice(refreshFailure).type, 'success');
});

test('las operaciones pendientes se limitan a la cuenta resuelta y a estados permitidos', async () => {
  const calls = [];
  const query = {
    select(value) { calls.push(['select', value]); return this; },
    eq(field, value) { calls.push(['eq', field, value]); return this; },
    in(field, value) { calls.push(['in', field, value]); return this; },
    order(field, options) { calls.push(['order', field, options]); return Promise.resolve({ data: [], error: null }); },
  };
  const client = { from(table) { calls.push(['from', table]); return query; } };
  assert.deepEqual(await listPendingOperations(client, 'tenant-id', 'account-id'), []);
  assert.ok(calls.some(([method, field, value]) => method === 'eq' && field === 'tenant_id' && value === 'tenant-id'));
  assert.equal(calls.some((call) => call[0] === 'eq' && call[1] === 'account_id' && call[2] === 'account-id'), true);
  assert.equal(calls.some((call) => call[0] === 'in' && call[1] === 'estado'
    && call[2].join(',') === 'pending_customer,pending_staff'), true);
});

test('confirmación y cancelación envían la sucursal y la operación', async () => {
  const calls = [];
  const client = { rpc: async (name, args) => {
    calls.push({ name, args });
    return { data: [{ estado: name.includes('confirmar') ? 'confirmed' : 'cancelled' }], error: null };
  } };
  assert.equal((await confirmRedeem(client, 'tenant-id', 'operation-id')).estado, 'confirmed');
  assert.equal((await cancelRedeem(client, 'tenant-id', 'operation-id')).estado, 'cancelled');
  assert.deepEqual(calls, [
    { name: 'fidelizacion_confirmar_redeem', args: { p_tenant_id: 'tenant-id', p_operation_id: 'operation-id' } },
    { name: 'fidelizacion_cancelar_redeem', args: { p_tenant_id: 'tenant-id', p_operation_id: 'operation-id' } },
  ]);
});

test('solo un redeem pending_staff vigente habilita confirmar y cancelar', () => {
  const pending = operationPresentation({ tipo: 'redeem', estado: 'pending_staff', expires_at: null });
  assert.deepEqual(pending.actions, ['confirm', 'cancel']);
  assert.deepEqual(operationPresentation({ tipo: 'redeem', estado: 'pending_customer', expires_at: null }).actions, []);
  assert.deepEqual(operationPresentation({
    tipo: 'redeem', estado: 'pending_staff', expires_at: '2020-01-01T00:00:00Z',
  }, new Date('2021-01-01T00:00:00Z')).actions, []);
});

test('expone estados seguros de loading, vacío y error', () => {
  assert.equal(panelStateText('loading'), 'Cargando información…');
  assert.match(panelStateText('empty'), /no hay operaciones pendientes/i);
  assert.doesNotMatch(panelStateText('error'), /sql|postgres|uuid/i);
});

test('el lock ignora un doble submit mientras la primera acción sigue en curso', async () => {
  const lock = createActionLock();
  let release;
  const first = lock.run(() => new Promise((resolve) => { release = resolve; }));
  const second = await lock.run(async () => 'duplicada');
  assert.deepEqual(second, { ignored: true });
  release('completada');
  assert.equal(await first, 'completada');
  assert.equal(await lock.run(async () => 'nuevo intento'), 'nuevo intento');
});

test('los errores de mutación no filtran mensajes del backend', async () => {
  const client = { rpc: async () => ({ data: null, error: { message: 'relation auth.users denied' } }) };
  await assert.rejects(() => confirmRedeem(client, 'tenant-id', 'operation-id'), {
    message: 'No pudimos completar la acción. Intentá nuevamente.',
  });
});


test('lista clientes con búsqueda y paginación mediante RPC', async () => {
  const calls = [];
  const client = { rpc: async (name, args) => {
    calls.push({ name, args });
    return { data: [{ account_id: 'a', cliente_email: 'a@example.invalid' }], error: null };
  } };
  assert.deepEqual(await listCustomers(client, 'tenant-id', '  ejemplo  ', 20), [{ account_id: 'a', cliente_email: 'a@example.invalid' }]);
  assert.deepEqual(calls[0], { name: 'fidelizacion_listar_clientes_staff', args: { p_tenant_id: 'tenant-id', p_busqueda: 'ejemplo', p_limite: 20, p_offset: 20, p_account_id: null } });
  await assert.rejects(() => listCustomers({ rpc: async () => ({ error: { message: 'privado' } }) }, 'tenant-id', '', 0), /No pudimos cargar/);
});
