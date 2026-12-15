import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authorizePasswordLink,
  invalidPasswordLink,
  passwordCallbackUrl,
  passwordPageUrl,
  readPasswordLink,
  requestOperatorPassword,
  updateOperatorPassword,
} from '../src/fidelizacion/operator-password.js';

const login = 'https://portal.example/fidelizacion/login/';
const page = 'https://portal.example/fidelizacion/contrasena/';
const validStaff = [{ rol: 'operador', tenant: {
  id: 'sucursal', activo: true, nombre: 'Comercio', public_qr_code: 'A'.repeat(32),
} }];

const recoveryLink = { type: 'recovery', accessToken: 'callback', refreshToken: 'refresh' };

function mock({ rows = validStaff, token = 'callback', currentUser = 'operator', refreshError } = {}) {
  const events = [];
  const query = {
    select() { return this; }, eq() { return this; }, order() { return this; },
    async range() { events.push('staff'); return { data: rows }; },
  };
  return { events, client: {
    from: () => query,
    auth: {
      getUser: async (jwt) => jwt && jwt !== token
        ? { error: new Error('invalid token') }
        : { data: { user: { id: jwt ? 'operator' : currentUser } } },
      refreshSession: async () => ({
        error: refreshError, data: { session: { user: { id: 'operator' } } },
      }),
      verifyOtp: async () => ({
        data: { user: { id: 'operator' }, session: { user: { id: 'operator' } } },
      }),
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
    assert.deepEqual(readPasswordLink(page + '#type=' + type + '&access_token=callback&refresh_token=refresh'),
      { ...recoveryLink, type });
  }
  for (const suffix of ['', '#type=recovery', '#type=signup&access_token=callback&refresh_token=refresh',
    '#type=invite&access_token=callback&refresh_token=refresh&token_hash=hash',
    '?error_code=otp_expired#type=invite&access_token=callback&refresh_token=refresh',
    '#error=access_denied&error_code=otp_expired']) {
    assert.equal(readPasswordLink(page + suffix), null);
  }
});

test('envía el callback de contraseña a la página fija y conserva el login normal', () => {
  assert.equal(passwordCallbackUrl(login), null);
  assert.equal(passwordCallbackUrl(login + '#type=magiclink&access_token=callback'), null);
  assert.equal(passwordCallbackUrl(login + '?error_code=otp_expired'), page);
  assert.equal(passwordCallbackUrl(login + '?redirect_to=https://evil.example/#type=invite&token_hash=hash'),
    page + '#type=invite&token_hash=hash');
});

test('rechaza sesión previa, sesión de otro usuario y cuentas ajenas al panel', async () => {
  await assert.rejects(authorizePasswordLink(mock().client, null), { message: invalidPasswordLink });
  await assert.rejects(authorizePasswordLink(mock({ token: 'previous' }).client, recoveryLink), { message: invalidPasswordLink });
  await assert.rejects(authorizePasswordLink(mock({ currentUser: 'other' }).client, recoveryLink), { message: invalidPasswordLink });
  await assert.rejects(authorizePasswordLink(mock({ refreshError: new Error('used') }).client, recoveryLink), { message: invalidPasswordLink });
  await assert.rejects(authorizePasswordLink(mock({ rows: [] }).client, recoveryLink), { name: 'UnauthorizedStaffError' });
  assert.equal(await authorizePasswordLink(mock().client, recoveryLink), 'operator');
  assert.equal(await authorizePasswordLink(mock().client, { type: 'invite', tokenHash: 'hash' }), 'operator');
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
