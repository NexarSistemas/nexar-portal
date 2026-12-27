import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { commercialViews, canCreateSales } from '../src/auth/auth.js';
import { recoveryCallback } from '../src/auth/recovery.js';
import { createRequestGuard } from '../src/dashboard/clientes.js';
import { commercialTitle } from '../src/ui/commercial.js';
import { renderShell } from '../src/ui/shell.js';

const source = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const startup = source.replace(/^import .*;\r?\n/gm, '').replace('void start();', 'start();');

for (const [rol, view, content] of [
  ['admin', 'inicio', 'Te damos la bienvenida'],
  ['vendedor', 'ventas', 'No encontramos ventas'],
  ['referidor', 'referidos', 'Referido de prueba'],
]) {
  test(`restaura la sesión de ${rol} y renderiza ${view}`, async () => {
    const root = {
      innerHTML: '',
      querySelector: (selector) => selector === '#logout' ? { addEventListener() {} } : null,
      querySelectorAll: () => [],
    };
    await vm.runInNewContext(startup, {
      window: { location: { href: 'https://portal.example/' }, addEventListener() {} },
      recoveryCallback,
      document: { createElement: () => ({}), head: { append() {} }, querySelector: () => root },
      NEXAR_FAVICON_DATA_URI: '',
      createRequestGuard,
      createVentasRequestGuard: createRequestGuard,
      getSupabaseClient: () => ({}),
      watchSession() {},
      restoreSession: async () => ({ user_id: 'usuario', nombre: 'Persona', rol, vendedor_id: 'ficha', activo: true }),
      commercialViews,
      canCreateSales,
      commercialTitle,
      renderShell,
      loadVentas: async () => [],
      loadAdminDashboard: async () => ({ metrics: [], months: [], sales: [] }),
      loadCommercialActivity: async () => ({
        items: [{ nombre_contacto: 'Referido de prueba', estado: 'registrado' }],
        hasNext: false,
      }),
    });
    await new Promise(setImmediate);
    assert.ok(root.innerHTML.includes(`<main class="portal-main" id="${view}">`));
    assert.ok(root.innerHTML.includes(content));
  });
}
