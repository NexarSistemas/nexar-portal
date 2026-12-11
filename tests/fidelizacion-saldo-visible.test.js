import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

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
    const state = {
      customers: [{ account_id: 'seleccionada', saldo: 150 }, other],
      customerSearch: 'cliente',
      customerOffset: 20,
      account: { account_id: 'seleccionada', saldo: 150 },
      operations: [],
    };
    const updated = { account_id: 'seleccionada', saldo };
    const operations = [{ id: 'pendiente' }];
    let reads = 0;
    let cleared = 0;
    const context = vm.createContext({
      state, client: {},
      listCustomers: async (_client, search, offset, limit, id) => {
        reads++;
        assert.deepEqual([search, offset, limit, id], ['', 0, 1, 'seleccionada']);
        return [updated];
      },
      listPendingOperations: async () => operations,
      runSuccessfulRefresh: async ({ refresh, onSuccess }) => { await refresh(); onSuccess(); },
      earnAttempts: { clear: () => { cleared++; } },
    });
    const synchronize = vm.runInContext(`(${source.slice(start, end)})`, context);
    await synchronize('seleccionada');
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