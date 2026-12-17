import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createActionLock } from '../src/fidelizacion/contracts.js';

const source = await readFile(new URL('../src/fidelizacion/operator.js', import.meta.url), 'utf8');
const extract = (a, b) => source.slice(source.indexOf(a), source.indexOf(b, source.indexOf(a)));

test('lista presencias vigentes y conserva el índice para seleccionar el cliente', () => {
  const target = { innerHTML: '', focus() {} };
  const expired = { expires_at: new Date(Date.now() - 1000).toISOString() };
  const active = { account_id: 'cliente', cliente_email: 'cliente@example.invalid', expires_at: new Date(Date.now() + 60000).toISOString() };
  const sandbox = vm.createContext({ state: { checkIns: [expired, active] }, root: { querySelector: () => target }, escapeHtml: (s) => s, icon: () => '' });
  vm.runInContext(extract('function renderCheckIns()', 'async function refreshCheckIns()') + '\nrenderCheckIns()', sandbox);
  assert.match(target.innerHTML, /data-check-in="1"/);
  assert.match(target.innerHTML, /cliente@example.invalid/);
  assert.equal(sandbox.state.checkIns[Number(target.innerHTML.match(/data-check-in="(\d+)"/)[1])], active);
});

test('búsqueda y selección siguen disponibles con una presencia vigente', async () => {
  const target = { innerHTML: '', focus() {} };
  const customer = { account_id: 'cliente', cliente_email: 'cliente@example.invalid', expires_at: new Date(Date.now() + 60000).toISOString() };
  const state = { access: { tenantId: 'a' }, lock: createActionLock(), checkIns: [customer], customers: [], operations: [] };
  const sandbox = vm.createContext({ state, client: {}, root: { querySelector: () => target }, escapeHtml: (s) => s, icon: () => '',
    listCustomers: async () => [customer], synchronizeAccountById: async (context, id) => { context.account = { account_id: id }; },
  });
  vm.runInContext(extract('function renderCheckIns()', 'async function refreshCheckIns()') + '\nfunction renderPanel() { renderCheckIns(); }\n' + extract('async function loadCustomers(', 'async function handleEarn('), sandbox);
  await sandbox.loadCustomers('cliente', 0);
  await sandbox.selectCustomer(customer);
  assert.equal(state.customerSearch, 'cliente');
  assert.equal(state.account.account_id, 'cliente');
  assert.equal(state.page, 'operaciones');
  assert.equal(state.loading, false);
});

for (const [name, call] of [
  ['búsqueda', "loadCustomers('x', 0)"], ['selección', "selectCustomer({ account_id: 'x' })"],
  ['acreditación', 'handleEarn(event)'], ['canje', "handleRedeem('confirm', 'x')"], ['actualización', 'refreshAccount()'],
]) {
  test(`libera loading si falla el render inicial durante ${name}`, async () => {
    const state = { access: { tenantId: 'a' }, lock: createActionLock(), account: { account_id: 'x' }, earnAttempts: { get: () => ({ key: 'key' }) } };
    let renders = 0;
    const sandbox = vm.createContext({ state, client: {}, root: { querySelector: () => null }, event: { preventDefault() {}, currentTarget: {} },
      FormData: class { get() { return '1'; } }, renderPanel: () => { if (++renders === 1) throw new Error('render fallido'); },
    });
    vm.runInContext(extract('async function loadCustomers(', 'async function refreshData('), sandbox);
    await vm.runInContext(call, sandbox);
    assert.equal(state.loading, false);
    assert.equal(renders, 2);
  });
}

test('un check-in tardío de otra sucursal no reemplaza ni renderiza la presencia actual', async () => {
  let resolve;
  const pending = new Promise((done) => { resolve = done; });
  const old = { access: { tenantId: 'a' }, checkIns: [] };
  const current = { access: { tenantId: 'b' }, checkIns: [{ account_id: 'b' }] };
  let renders = 0;
  const sandbox = vm.createContext({ state: old, checkInEnabled: true, document: { hidden: false }, client: {}, listCheckIns: () => {}, listCustomers: () => {},
    loadCheckIns: () => pending, renderCheckIns: () => { renders++; } });
  vm.runInContext(extract('async function refreshCheckIns()', 'async function loadQueue('), sandbox);
  const load = sandbox.refreshCheckIns();
  sandbox.state = current;
  resolve([{ account_id: 'a' }]);
  await load;
  assert.equal(current.checkIns[0].account_id, 'b');
  assert.equal(renders, 0);
  assert.equal(old.checkInLoading, false);
});

test('permite cambiar de operación después de seleccionar una presencia', () => {
  let click;
  const state = { loading: false, mode: 'earn', account: { account_id: 'cliente' } };
  const content = { addEventListener: (_type, handler) => { click = handler; } };
  const sandbox = vm.createContext({ state, root: { querySelector: (selector) => selector === '#contenido' ? content : selector === '#logout' ? { addEventListener() {} } : null, querySelectorAll: () => [] }, logout() {}, renderPanel() {} });
  vm.runInContext(extract('function bindPanelEvents()', 'async function loadCustomers(') + '\nbindPanelEvents()', sandbox);
  click({ target: { closest: () => ({ dataset: { mode: 'redeem' } }) } });
  assert.equal(state.mode, 'redeem');
});
