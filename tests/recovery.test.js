import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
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
    const guard = () => ({ next() {} });
    await vm.runInNewContext(startup, {
      NEXAR_FAVICON_DATA_URI: '',
      document: { createElement: () => ({}), head: { append() {} }, querySelector: () => root },
      window: {
        location: { href: url + fragment }, addEventListener() {},
        history: { replaceState(_state, _title, href) { assert.equal(href, url); cleaned = true; } },
      },
      createRequestGuard: guard, createVentasRequestGuard: guard,
      recoveryCallback, invalidRecovery, authorizeRecovery,
      createPortalRecoveryClient: () => {
        assert.ok(cleaned);
        return { auth: {
          onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
          setSession: async () => ({ data: { session: { user: { id: 'recovery-user' } } } }),
        } };
      },
      renderRecovery() { recoveryRendered = true; },
      renderLogin(_root, { message }) { assert.equal(message, invalidRecovery); },
      getSupabaseClient() { assert.fail('El callback no debe iniciar la sesión normal'); },
    });
    assert.ok(cleaned);
    assert.equal(recoveryRendered, valid);
  });
}
