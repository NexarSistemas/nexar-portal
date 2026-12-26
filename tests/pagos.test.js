import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPagoDetail, loadPagos } from '../src/dashboard/pagos.js';
import { renderPagos } from '../src/ui/pagos.js';
import { renderShell } from '../src/ui/shell.js';

function readClient(calls, response) {
  const builder = Object.fromEntries(['from', 'select', 'eq', 'order', 'range', 'maybeSingle'].map((method) => [
    method, (...args) => { calls.push([method, ...args]); return builder; },
  ]));
  builder.then = (resolve) => Promise.resolve(response).then(resolve);
  return builder;
}

const safeProjection = 'id,venta_id,monto,moneda,proveedor_origen,estado_proveedor,decision_administrativa,created_at,ventas!pagos_venta_id_fkey(fecha_venta,clientes!ventas_cliente_id_fkey(nombre_completo))';

test('lista pagos por página con la proyección autorizada y relaciones opcionales', async () => {
  const calls = [];
  const data = Array.from({ length: 26 }, (_, id) => ({ id, ventas: null }));
  assert.deepEqual(await loadPagos(readClient(calls, { data }), 1), { items: data.slice(0, 25), hasNext: true });
  assert.deepEqual(calls, [
    ['from', 'pagos'], ['select', safeProjection],
    ['order', 'created_at', { ascending: false, nullsFirst: false }], ['order', 'id', { ascending: false }],
    ['range', 25, 50],
  ]);
  assert.deepEqual(await loadPagos(readClient([], { data: [] })), { items: [], hasNext: false });
});

test('lee el detalle por ID y propaga errores del listado y del detalle', async () => {
  const calls = [];
  const data = { id: 'pago-1' };
  assert.equal(await loadPagoDetail(readClient(calls, { data }), data.id), data);
  assert.deepEqual(calls, [
    ['from', 'pagos'], ['select', safeProjection], ['eq', 'id', data.id], ['maybeSingle'],
  ]);
  assert.equal(await loadPagoDetail(readClient([], { data: null }), data.id), null);
  const error = new Error('permiso denegado');
  await assert.rejects(loadPagos(readClient([], { error })), error);
  await assert.rejects(loadPagoDetail(readClient([], { error }), data.id), error);
});

test('muestra estados independientes, moneda, vínculos y datos faltantes sin inferir valores', () => {
  const payment = {
    id: 'pago-1', monto: 1234, moneda: 'USD', proveedor_origen: 'Mercado Pago',
    estado_proveedor: 'approved', decision_administrativa: '<en revisión>',
    venta_id: 'venta-1', ventas: { clientes: { nombre_completo: '<Cliente>' } },
  };
  const unlinked = { id: 'pago-2', monto: 0, moneda: null };
  const html = renderPagos({ status: 'ready', items: [payment, unlinked], detail: { status: 'ready', data: payment } });
  for (const label of ['1.234,00 · USD', 'Mercado Pago', 'approved', '&lt;en revisión&gt;',
    'venta-1', '&lt;Cliente&gt;', 'Sin venta vinculada', '0 · Moneda sin dato', 'No disponible en esta consulta']) {
    assert.ok(html.includes(label), label);
  }
  assert.doesNotMatch(html, /<Cliente>|<en revisión>|\bARS\b/);
});

test('renderiza carga, vacío, error y reintento en listado y detalle', () => {
  assert.match(renderPagos(null), /Cargando pagos/);
  assert.match(renderPagos({ status: 'empty' }), /No hay pagos/);
  assert.match(renderPagos({ status: 'error' }), /id="retry-payments"/);
  assert.match(renderPagos({ detail: { status: 'loading' } }), /Cargando detalle/);
  assert.match(renderPagos({ detail: { status: 'empty' } }), /El pago ya no está disponible/);
  assert.match(renderPagos({ detail: { status: 'error' } }), /id="retry-payment-detail"/);
});

test('solo renderiza la navegación y el módulo para administradores', () => {
  const root = { innerHTML: '', querySelector: () => ({ addEventListener() {} }) };
  const onLogout = async () => {};
  renderShell(root, { rol: 'admin', nombre: 'Admin' }, onLogout, null, null, 'pagos');
  assert.match(root.innerHTML, /data-admin-view="pagos" aria-current="page"/);
  assert.match(root.innerHTML, /Pagos registrados/);
  assert.doesNotMatch(root.innerHTML, /Cargando resumen operativo/);
  renderShell(root, { rol: 'vendedor', nombre: 'Vendedor' }, onLogout, null, null, 'pagos');
  assert.doesNotMatch(root.innerHTML, /data-admin-view="pagos"|Pagos registrados/);
});
