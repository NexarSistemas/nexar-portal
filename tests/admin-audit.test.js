import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuditHandler } from '../supabase/functions/admin-audit-log/handler.js';
import { loadAdminAudit } from '../src/dashboard/admin.js';
import { renderAdminDashboard } from '../src/ui/admin-dashboard.js';

const origin = 'https://portal.example.test';
const userId = 'a1111111-2222-4333-8444-555555555555';
const bearer = 'Bearer synthetic.jwt.signature';
const entry = { created_at: '2026-12-01T15:00:00Z', administrator: '<Admin>', entity_type: 'license', action: 'renew' };

function fixture(...results) {
  const calls = [];
  const handle = createAuditHandler({
    supabaseUrl: 'https://supabase.example.test', publicKey: 'synthetic-public',
    serviceKey: 'synthetic-server', allowedOrigins: origin,
    fetcher: async (url, options) => {
      calls.push({ url, ...options });
      if (!results.length) throw new Error('Llamada inesperada');
      return results.shift();
    },
  });
  return { handle, calls };
}

function request(query = '', { method = 'GET', headers = { Origin: origin, Authorization: bearer } } = {}) {
  return new Request(`https://supabase.example.test/functions/v1/admin-audit-log${query}`, { method, headers });
}

const auth = () => Response.json({ id: userId });
const admin = () => Response.json([{ rol: 'admin', activo: true }]);

test('consulta la bitácora con proyección fija, solo GET y credenciales separadas', async () => {
  const { handle, calls } = fixture(auth(), admin(), Response.json([{ ...entry, metadata: 'privada' }, entry]));
  const response = await handle(request('?page=2&limit=1'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
  assert.deepEqual(await response.json(), { items: [entry], hasNext: true });
  assert.deepEqual(calls.map(({ url, method }) => [url.pathname, method]), [
    ['/auth/v1/user', 'GET'], ['/rest/v1/perfiles', 'GET'], ['/rest/v1/admin_audit_log', 'GET'],
  ]);
  assert.deepEqual(calls[1].headers, { apikey: 'synthetic-public', Authorization: bearer });
  assert.equal(calls[1].url.searchParams.get('user_id'), `eq.${userId}`);
  assert.deepEqual(calls[2].headers, { apikey: 'synthetic-server', Authorization: 'Bearer synthetic-server' });
  assert.deepEqual(Object.fromEntries(calls[2].url.searchParams), {
    select: 'created_at,administrator,entity_type,action', order: 'created_at.desc,id.desc', offset: '2', limit: '2',
  });
});

test('permite el preflight legítimo y rechaza orígenes ajenos o métodos de escritura', async () => {
  const { handle, calls } = fixture();
  const preflight = await handle(request('', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' } }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(preflight.headers.get('Access-Control-Allow-Methods'), 'GET, OPTIONS');
  const denied = await handle(request('', { headers: { Origin: `${origin}.evil.test`, Authorization: bearer } }));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal((await handle(request('', { headers: { Authorization: bearer } }))).status, 403);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
    assert.equal((await handle(request('', { method }))).status, 405);
  }
  assert.equal(calls.length, 0);
});

test('rechaza ausencia de JWT, JWT malformado, inválido o vencido e identidad anónima', async () => {
  const unauthenticated = fixture();
  for (const headers of [{ Origin: origin }, { Origin: origin, Authorization: 'Bearer invalid' }]) {
    assert.equal((await unauthenticated.handle(request('', { headers }))).status, 401);
  }
  assert.equal(unauthenticated.calls.length, 0);
  for (const message of ['invalid JWT signature', 'JWT expired']) {
    const { handle, calls } = fixture(Response.json({ message }, { status: 401 }));
    const response = await handle(request());
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Sesión inválida.' });
    assert.equal(calls.length, 1);
  }
  const anonymous = fixture(Response.json({ id: userId, is_anonymous: true }));
  assert.equal((await anonymous.handle(request())).status, 401);
  assert.equal(anonymous.calls.length, 1);
});

test('rechaza vendedor, administrador comercial, administrador inactivo y perfil ausente', async () => {
  for (const profiles of [[{ rol: 'vendedor', activo: true }], [{ rol: 'admin_comercial', activo: true }], [{ rol: 'admin', activo: false }], []]) {
    const { handle, calls } = fixture(auth(), Response.json(profiles));
    assert.equal((await handle(request())).status, 403);
    assert.equal(calls.length, 2);
    assert.ok(calls.every(({ headers }) => headers.apikey === 'synthetic-public'));
  }
});

test('rechaza parámetros fuera de contrato y limita la última página', async () => {
  const invalid = fixture();
  for (const query of ['?page=-1', '?page=200', '?page=0&page=1', '?limit=0', '?limit=51', '?limit=1.2', '?select=*', '?table=perfiles', '?actor=admin']) {
    assert.equal((await invalid.handle(request(query))).status, 400, query);
  }
  assert.equal(invalid.calls.length, 0);
  const last = fixture(auth(), admin(), Response.json(Array(51).fill(entry)));
  const response = await last.handle(request('?page=199&limit=50'));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.items.length, 50);
  assert.equal(data.hasNext, false);
  assert.equal(last.calls[2].url.searchParams.get('offset'), '9950');
});

test('oculta detalles de errores de Auth, perfiles o auditoría', async () => {
  const failed = () => Response.json({ message: 'detalle interno' }, { status: 500 });
  for (const upstream of [[failed()], [auth(), failed()], [auth(), admin(), failed()]]) {
    const { handle } = fixture(...upstream);
    const response = await handle(request());
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'No pudimos consultar la bitácora.' });
  }
});

test('el panel reutiliza la bitácora de Inicio y el cliente invoca solo GET', async () => {
  const data = { items: [entry], hasNext: true };
  const client = { functions: { invoke: async (name, options) => {
    assert.equal(name, 'admin-audit-log?page=0');
    assert.deepEqual(options, { method: 'GET' });
    return { data };
  } } };
  assert.deepEqual(await loadAdminAudit(client, 0), data);
  const dashboard = { status: 'ready', metrics: [], months: [], sales: [] };
  assert.match(renderAdminDashboard(dashboard), /Consultar bitácora/);
  assert.match(renderAdminDashboard({ ...dashboard, audit: { status: 'error', page: 0 } }), /Reintentar/);
  const html = renderAdminDashboard({ ...dashboard, audit: { status: 'ready', page: 0, ...data } });
  assert.equal([...html.matchAll(/Actividad reciente/g)].length, 1);
  assert.match(html, /&lt;Admin&gt;/);
  assert.match(html, /data-audit-page="1"\s*>Siguiente/);
});
