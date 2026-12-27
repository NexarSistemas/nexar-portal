import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { commercialViews } from '../src/auth/auth.js';
import { watchSession } from '../src/auth/session.js';
import { createRequestGuard } from '../src/dashboard/clientes.js';
import { authorizeRecovery, invalidRecovery, recoveryCallback, requestRecovery, updateRecoveryPassword } from '../src/auth/recovery.js';

const url = 'https://example.test/nexar-portal/';

test('envía la recuperación a la ruta real del Portal, sin parámetros previos', async () => {
  let request;
  await requestRecovery({ auth: { resetPasswordForEmail(...args) { request = args; } } }, ' mail@example.test ', url + '?other=1#inicio');
  assert.deepEqual(request, ['mail@example.test', { redirectTo: url + '?recovery=1' }]);
  assert.equal(recoveryCallback(url), null);
});

test('acepta PASSWORD_RECOVERY y usa esa sesión para actualizar la contraseña', async () => {
  let notify;
  let updated;
  const session = { user: { id: 'recovery-user' } };
  const client = { auth: {
    onAuthStateChange(callback) {
      notify = callback;
      return { data: { subscription: { unsubscribe() {} } } };
    },
    async verifyOtp(args) {
      assert.deepEqual(args, { token_hash: 'one-use', type: 'recovery' });
      notify('PASSWORD_RECOVERY', session);
      return { data: { session } };
    },
    async updateUser(payload) { updated = payload; return {}; },
  } };
  const callback = recoveryCallback(url + '?token_hash=one-use&type=recovery');
  assert.equal(callback.cleanUrl, url);
  await authorizeRecovery(client, callback.credentials);
  await updateRecoveryPassword(client, 'clave1234', 'clave1234');
  assert.deepEqual(updated, { password: 'clave1234' });
  client.auth.verifyOtp = async () => ({ error: { code: 'otp_expired' } });
  await assert.rejects(authorizeRecovery(client, callback.credentials), { message: invalidRecovery });
});

test('rechaza contraseñas cortas o distintas y muestra errores de actualización sin detalles del proveedor', async () => {
  let updates = 0;
  const client = { auth: { async updateUser() { updates++; return { error: { message: 'detalle interno' } }; } } };
  await assert.rejects(updateRecoveryPassword(client, 'corta', 'corta'), /8 caracteres/);
  await assert.rejects(updateRecoveryPassword(client, 'distinta1', 'distinta2'), /no coinciden/);
  assert.equal(updates, 0);
  await assert.rejects(updateRecoveryPassword(client, 'clave1234', 'clave1234'), /No pudimos guardar/);
  assert.equal(updates, 1);
});

const startup = (await readFile(new URL('../src/main.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\r?\n/gm, '').replace('void start();', 'start();');

for (const [fragment, valid] of [
  ['#type=recovery&access_token=fixture&refresh_token=fixture', true],
  ['#error=access_denied&error_code=otp_expired', false],
]) {
  test(`aísla el callback ${valid ? 'válido' : 'vencido'} del arranque normal y limpia la URL`, async () => {
    const root = {};
    let cleaned = false;
    let recoveryRendered = false;
    let returnToLogin;
    let emit;
    let subscriptions = 0;
    const normalClient = { auth: { onAuthStateChange(callback) {
      subscriptions++;
      emit = callback;
      return { data: { subscription: { unsubscribe() {} } } };
    } } };
    await vm.runInNewContext(startup, {
      NEXAR_FAVICON_DATA_URI: '',
      document: { createElement: () => ({}), head: { append() {} }, querySelector: () => root },
      window: {
        location: { href: url + fragment }, addEventListener() {},
        history: { replaceState(_state, _title, href) { assert.equal(href, url); cleaned = true; } },
      },
      createRequestGuard, createVentasRequestGuard: createRequestGuard,
      recoveryCallback, invalidRecovery, authorizeRecovery,
      createPortalRecoveryClient: () => {
        assert.ok(cleaned);
        return { auth: {
          onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
          setSession: async () => ({ data: { session: { user: { id: 'recovery-user' } } } }),
        } };
      },
      renderRecovery(_root, _submit, onReturn) { recoveryRendered = true; returnToLogin = onReturn; },
      renderLogin(target, { message }) { target.innerHTML = message || 'Ingreso'; },
      getSupabaseClient: () => normalClient,
      watchSession,
      commercialViews,
      commercialTitle: () => 'Referidos',
      loadCommercialActivity: async () => ({ items: [], hasNext: false }),
      resolveProfile: async (id) => ({ user_id: id, rol: 'referidor', vendedor_id: id }),
      renderShell(target, profile) { target.innerHTML = profile.user_id; },
    });
    assert.ok(cleaned);
    assert.equal(recoveryRendered, valid);
    if (valid) {
      assert.equal(subscriptions, 0);
      returnToLogin();
      returnToLogin();
    }
    assert.equal(root.innerHTML, valid ? 'Ingreso' : invalidRecovery);
    assert.equal(subscriptions, 1);
    emit('SIGNED_IN', { user: { id: 'primero' } });
    await new Promise(setImmediate);
    assert.equal(root.innerHTML, 'primero');
    emit('SIGNED_IN', { user: { id: 'segundo' } });
    assert.equal(root.innerHTML, 'Ingreso');
    await new Promise(setImmediate);
    assert.equal(root.innerHTML, 'segundo');
    emit('SIGNED_IN', { user: { id: 'tercero' } });
    emit('SIGNED_OUT', null);
    await new Promise(setImmediate);
    assert.equal(root.innerHTML, 'Ingreso');
  });
}
