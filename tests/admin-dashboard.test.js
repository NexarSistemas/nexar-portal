import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAdminDashboard } from '../src/dashboard/admin.js';
import { renderAdminDashboard } from '../src/ui/admin-dashboard.js';
import { renderShell } from '../src/ui/shell.js';

function readClient(calls, error = null) {
  return {
    from(table) {
      return { select(column, options) {
        const call = { table, column, options, filters: [] };
        calls.push(call);
        return {
          eq(...args) { call.filters.push(['eq', ...args]); return this; },
          gte(...args) { call.filters.push(['gte', ...args]); return this; },
          lt(...args) { call.filters.push(['lt', ...args]); return this; },
          order(...args) { call.order = args; return this; },
          limit(value) { call.limit = value; return this; },
          then(resolve) { return Promise.resolve({ count: 2, data: [], error }).then(resolve); },
        };
      } };
    },
  };
}

test('usa conteos exactos, rangos de Argentina y una lista de ventas acotada', async () => {
  const calls = [];
  const data = await loadAdminDashboard(readClient(calls), new Date('2026-01-01T02:59:00Z'));
  assert.deepEqual(data.metrics.map(({ key, value }) => [key, value]), [
    ['clientes', 2], ['ventas', 2], ['licencias', 2], ['vendedores', 2], ['comisiones', 2],
  ]);
  const counts = calls.filter(({ options }) => options?.head);
  assert.equal(counts.length, 11);
  assert.ok(counts.every(({ options }) => options.count === 'exact'));
  const months = counts.filter(({ filters }) => filters[0]?.[0] === 'gte');
  assert.equal(months.length, 6);
  assert.deepEqual(months.at(-1).filters, [
    ['gte', 'fecha_venta', '2025-12-01T03:00:00.000Z'],
    ['lt', 'fecha_venta', '2026-01-01T03:00:00.000Z'],
  ]);
  for (const table of ['ventas', 'comisiones']) {
    assert.ok(counts.some((call) => call.table === table && call.filters[0]?.join() === 'eq,estado,pendiente'));
  }
  const recent = calls.find(({ options }) => !options);
  assert.equal(recent.table, 'ventas');
  assert.equal(recent.limit, 5);
  assert.match(recent.column, /clientes\(nombre_completo\)/);
  assert.deepEqual(recent.order, ['fecha_venta', { ascending: false }]);
});

test('propaga errores de lectura para ofrecer reintento sin cerrar sesión', async () => {
  await assert.rejects(loadAdminDashboard(readClient([], new Error('denied'))), /denied/);
});

test('renderiza estados vacíos y ventas con la moneda registrada y texto escapado', () => {
  assert.match(renderAdminDashboard({ status: 'loading' }), /Cargando resumen operativo/);
  assert.match(renderAdminDashboard({ status: 'error' }), /Reintentar/);
  const dashboard = { status: 'ready', metrics: [], months: [{ label: 'ene', value: 0 }], sales: [] };
  assert.match(renderAdminDashboard(dashboard), /Aún no hay ventas en este período/);
  assert.match(renderAdminDashboard(dashboard), /Aún no hay ventas registradas/);
  const html = renderAdminDashboard({
    ...dashboard, months: [{ label: 'ene', value: 1 }], pendingSales: 1,
    sales: [{
      fecha_venta: '2026-01-23T13:00:00Z', clientes: { nombre_completo: '<Cliente>' },
      estado: 'pendiente', importe_total: 1234, moneda: 'ARS',
    }],
  });
  assert.match(html, /&lt;Cliente&gt;/);
  assert.match(html, /1\.234,00/);
  assert.match(html, /Ventas pendientes/);
  assert.match(html, /Cantidad de ventas por mes/);
});

test('ofrece al vendedor su actividad sin dashboard administrativo', () => {
  const root = {
    innerHTML: '',
    querySelector: () => ({ addEventListener() {} }),
  };

  renderShell(root, { rol: 'vendedor', nombre: 'Vendedor' }, async () => {}, null, null, 'ventas');

  assert.match(root.innerHTML, /data-admin-view="ventas"/);
  assert.match(root.innerHTML, /data-admin-view="comisiones"/);
  assert.doesNotMatch(root.innerHTML, /data-admin-view="(clientes|pagos|vendedores|referidos)"/);
  assert.doesNotMatch(root.innerHTML, /Resumen operativo/);
});
