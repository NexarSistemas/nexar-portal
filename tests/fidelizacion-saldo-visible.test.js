import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createActionLock } from '../src/fidelizacion/contracts.js';
import { createEarnAttemptStore } from '../src/fidelizacion/earn-flow.js';
import { branchSelector, staffPages } from '../src/fidelizacion/negocios-view.js';

const source = await readFile(new URL('../src/fidelizacion/operator.js', import.meta.url), 'utf8');
const start = source.indexOf('async function synchronizeAccountById(');
const end = source.indexOf('\nasync function logout()', start);
assert.ok(start >= 0 && end > start);

for (const [scenario, saldo] of [
  ['canje confirmado', 80],
  ['actualización manual de cuenta', 120],
  ['acreditación confirmada y posterior actualización', 170],
  ['cancelación de canje', 150],
]) {
  test(`actualiza la fila tras ${scenario} y conserva las demás`, async () => {
    const other = { account_id: 'otra', saldo: 42 };
    let cleared = 0;
    const state = {
      access: { tenantId: 'sucursal' },
      earnAttempts: { clear: () => { cleared++; } },
      customers: [{ account_id: 'seleccionada', saldo: 150 }, other],
      customerSearch: 'cliente',
      customerOffset: 20,
      account: { account_id: 'seleccionada', saldo: 150 },
      operations: [],
    };
    const updated = { account_id: 'seleccionada', saldo };
    const operations = [{ id: 'pendiente' }];
    let reads = 0;
    const context = vm.createContext({
      state, client: {},
      listCustomers: async (_client, tenantId, search, offset, limit, id) => {
        reads++;
        assert.deepEqual([tenantId, search, offset, limit, id], ['sucursal', '', 0, 1, 'seleccionada']);
        return [updated];
      },
      listPendingOperations: async (_client, tenantId, id) => {
        assert.deepEqual([tenantId, id], ['sucursal', 'seleccionada']);
        return operations;
      },
      runSuccessfulRefresh: async ({ refresh, onSuccess }) => { await refresh(); onSuccess(); },
    });
    const synchronize = vm.runInContext(`(${source.slice(start, end)})`, context);
    await synchronize(state, 'seleccionada');
    assert.equal(reads, 1);
    assert.equal(cleared, 1);
    assert.equal(state.account, updated);
    assert.equal(state.operations, operations);
    assert.equal(state.customers[0], updated);
    assert.equal(state.customers[1], other);
    assert.equal(state.customerSearch, 'cliente');
    assert.equal(state.customerOffset, 20);
  });
}

test('cambia de administrador a operador y descarta la cuenta, el QR y las lecturas tardías', async () => {
  const a = { tenantId: 'a', tenantName: 'Centro', tenantQrCode: 'qr-a', role: 'admin' };
  const b = { tenantId: 'b', tenantName: 'Norte & Sur', tenantQrCode: 'qr-b', role: 'operador' };
  const rendered = [];
  const calls = [];
  const pending = Promise.withResolvers();
  let disposed = 0;
  let nextKey = 0;
  const sandbox = vm.createContext({
    state: null, memberships: [a, b], client: {},
    disposePage: () => { disposed++; },
    crypto: { randomUUID: () => `key-${++nextKey}` },
    createActionLock, createEarnAttemptStore, staffPages,
    window: { location: {} },
    getSessionUser: async () => ({ id: 'mismo-usuario' }),
    resolveStaffMemberships: async (_client, id) => {
      assert.equal(id, 'mismo-usuario');
      return [a, b];
    },
    commerceQrUrl: (code) => code,
    createCommerceQrImage: async (url) => `imagen-${url}`,
    renderLoading: () => rendered.push('loading'),
    renderPanel: () => rendered.push(sandbox.state.access.tenantId),
    listCustomers: async (_client, id) => {
      calls.push(id);
      return id === 'a' ? pending.promise : [];
    },
    loadQueue: () => {}, refreshCheckIns: () => {},
    loadSummary: () => assert.fail('Un operador no puede cargar el resumen de administrador'),
  });
  const extract = (from, to) => source.slice(source.indexOf(from), source.indexOf(to));
  const behavior = [
    extract('function newBranchState(', 'function loginUrl('),
    extract('function clearBranch(', 'function renderBranchPicker('),
    extract('async function mountBranch(', 'function switchPage('),
    extract('async function loadCustomers(', 'async function selectCustomer('),
    '({ newBranchState, loadCustomers, selectBranch })',
  ].join('\n');
  const { newBranchState, loadCustomers, selectBranch } = vm.runInContext(behavior, sandbox);
  sandbox.state = newBranchState(a);
  const previous = sandbox.state;
  previous.account = { account_id: 'cliente-a' };
  previous.operations = [{ id: 'canje-a' }];
  previous.checkIns = [{ account_id: 'presente-a' }];
  previous.customerSearch = 'cliente privado';
  previous.commerceQrImage = 'imagen-qr-a';
  const previousKey = previous.earnAttempts.get('intento').key;

  assert.match(branchSelector([a, b]), /Seleccioná una sucursal/);
  assert.match(branchSelector([a, b], b.tenantId), /value="b" selected>Norte &amp; Sur/);
  const staleLoad = loadCustomers('cliente privado', 0);
  await selectBranch('tenant-inventado');
  assert.equal(sandbox.state, previous);
  await selectBranch('b');
  assert.equal(disposed, 1);
  assert.equal(sandbox.state.page, 'operaciones');
  assert.equal(sandbox.state.access.role, 'operador');
  assert.equal(sandbox.state.account, null);
  assert.equal(sandbox.state.operations.length, 0);
  assert.equal(sandbox.state.checkIns.length, 0);
  assert.equal(sandbox.state.customerSearch, '');
  assert.equal(sandbox.state.commerceQrImage, 'imagen-qr-b');
  assert.notEqual(sandbox.state.earnAttempts.get('intento').key, previousKey);

  const renderCount = rendered.length;
  pending.resolve([{ cliente_email: 'privado@example.invalid' }]);
  await staleLoad;
  assert.equal(rendered.length, renderCount);
  assert.equal(sandbox.state.customers.length, 0);
  assert.deepEqual(calls, ['a', 'b']);
});
