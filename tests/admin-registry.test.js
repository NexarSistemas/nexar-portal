import assert from 'node:assert/strict';
import test from 'node:test';
import { loadCommercialActivity, renderCommercialActivity } from '../src/ui/commercial.js';
import { renderShell } from '../src/ui/shell.js';

test('todas las vistas admin montan el mismo shell y marcan la navegación activa', () => {
  const views = ['inicio', 'clientes', 'ventas', 'pagos', 'licencias', 'vendedores', 'referidos', 'comisiones', 'liquidaciones'];
  for (const view of views) {
    const root = { innerHTML: '', querySelector: () => ({ addEventListener() {} }) };
    renderShell(root, { rol: 'admin', nombre: 'Admin' }, async () => {}, null, null, view);
    assert.match(root.innerHTML, /class="portal-layout admin-layout admin-dashboard-layout"/);
    assert.match(root.innerHTML, new RegExp(`data-admin-view="${view}" aria-current="page"`));
    assert.equal(Array.from(root.innerHTML.matchAll(/aria-current="page"/g)).length, 1);
    assert.match(root.innerHTML, /id="dashboard-search"/);
  }
});

test('licencias y liquidaciones usan proyecciones existentes con paginación estable', async () => {
  const calls = [];
  const query = {
    select(fields) { calls.push(['select', fields]); return this; },
    eq(field, value) { calls.push(['eq', field, value]); return this; },
    order(field) { calls.push(['order', field]); return this; },
    range(from, to) { calls.push(['range', from, to]); return { data: Array(51).fill({}) }; },
  };
  const client = { from(table) { calls.push(['from', table]); return query; } };
  const licenses = await loadCommercialActivity(client, 'licencias', 1, 'admin');
  assert.equal(licenses.items.length, 50);
  assert.equal(licenses.hasNext, true);
  assert.deepEqual(calls.splice(0), [
    ['from', 'licencias'], ['select', 'license_key,producto,plan,plan_vendido,expira'],
    ['order', 'created_at'], ['order', 'license_key'], ['range', 50, 100],
  ]);
  await loadCommercialActivity(client, 'liquidaciones', 0, 'admin');
  assert.deepEqual(calls.splice(0), [
    ['from', 'comisiones_actividad_comercial'], ['select', 'codigo_vendedor,tipo,producto,monto,paid_at'],
    ['eq', 'estado', 'pagada'], ['order', 'paid_at'], ['order', 'id'], ['range', 0, 50],
  ]);
  await loadCommercialActivity(client, 'comisiones', 0, 'vendedor');
  assert.deepEqual(calls[0], ['from', 'comisiones']);
});

test('el listado de licencias escapa los valores de Supabase', () => {
  const html = renderCommercialActivity('licencias', {
    view: 'licencias', status: 'ready', page: 0, items: [{ license_key: '<clave>', plan_vendido: 'Anual', expira: '2027-12-15' }],
  });
  assert.match(html, /<td>&lt;clave&gt;<\/td>/);
  assert.match(html, /<td>Anual<\/td>/);
  assert.match(html, /<td>15 dic 2027<\/td>/);
});
