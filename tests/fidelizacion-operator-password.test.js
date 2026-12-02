import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authorizePasswordLink,
  invalidPasswordLink,
  passwordPageUrl,
  readPasswordLink,
  requestOperatorPassword,
  updateOperatorPassword,
} from '../src/fidelizacion/operator-password.js';

const login = 'https://portal.example/fidelizacion/login/';
const page = 'https://portal.example/fidelizacion/contrasena/';
const validStaff = [{ rol: 'operador', tenant: {
  activo: true, nombre: 'Comercio', public_qr_code: 'A'.repeat(32),
} }];

function mock({ rows = validStaff, token = 'callback', currentUser = 'operator' } = {}) {
  const events = [];
  const query = {
    select() { return this; }, eq() { return this; }, in() { return this; },
    async limit() { events.push('staff'); return { data: rows }; },
  };
  return { events, client: {
    from: () => query,
    auth: {
      getSession: async () => ({ data: { session: { access_token: token, user: { id: 'operator' } } } }),
      getUser: async () => ({ data: { user: { id: currentUser } } }),
      updateUser: async () => { events.push('update'); return { error: null }; },
    },
  } };
}

test('solicita recuperación HTTPS y mantiene el mismo mensaje ante errores de Auth', async () => {
  const seen = [];
  const send = (error) => requestOperatorPassword({ auth: {
    async resetPasswordForEmail(...args) { seen.push(args); if (error instanceof Error) throw error; return { error }; },
  } }, ' Demo@Example.COM ', login);
  const success = await send(null);
  assert.equal(await send({ code: 'user_not_found' }), success);
  assert.equal(await send(new Error('network')), success);
  assert.deepEqual(seen[0], ['demo@example.com', { redirectTo: page }]);
  assert.throws(() => passwordPageUrl(login.replace('https:', 'http:')), /HTTPS/);
});

test('acepta los fragmentos de invitación y recuperación; descarta enlaces incompletos o con error', () => {
  for (const type of ['invite', 'recovery']) {
    assert.equal(readPasswordLink(page + '#type=' + type + '&access_token=callback&refresh_token=refresh'), 'callback');
  }
  for (const suffix of ['', '#type=recovery', '#type=signup&access_token=callback&refresh_token=refresh',
    '?error_code=otp_expired#type=invite&access_token=callback&refresh_token=refresh',
    '#error=access_denied&error_code=otp_expired']) {
    assert.equal(readPasswordLink(page + suffix), null);
  }
});

test('rechaza sesión previa, sesión de otro usuario y cuentas ajenas al panel', async () => {
  await assert.rejects(authorizePasswordLink(mock().client, null), { message: invalidPasswordLink });
  await assert.rejects(authorizePasswordLink(mock({ token: 'previous' }).client, 'callback'), { message: invalidPasswordLink });
  await assert.rejects(authorizePasswordLink(mock({ currentUser: 'other' }).client, 'callback'), { message: invalidPasswordLink });
  await assert.rejects(authorizePasswordLink(mock({ rows: [] }).client, 'callback'), { name: 'UnauthorizedStaffError' });
  assert.equal(await authorizePasswordLink(mock().client, 'callback'), 'operator');
});

test('vuelve a validar sesión y rol antes de guardar una contraseña válida y confirmada', async () => {
  const { client, events } = mock();
  await assert.rejects(updateOperatorPassword(client, 'operator', 'short', 'short'), /8 caracteres/);
  await assert.rejects(updateOperatorPassword(client, 'operator', 'example-a', 'example-b'), /no coinciden/);
  await assert.rejects(updateOperatorPassword(client, 'previous', 'example-a', 'example-a'), { message: invalidPasswordLink });
  const unauthorized = mock({ rows: [] });
  await assert.rejects(updateOperatorPassword(unauthorized.client, 'operator', 'example-a', 'example-a'), { name: 'UnauthorizedStaffError' });
  assert.deepEqual(unauthorized.events, ['staff']);
  assert.deepEqual(events, []);
  await updateOperatorPassword(client, 'operator', 'example-a', 'example-a');
  assert.deepEqual(events, ['staff', 'update']);
});