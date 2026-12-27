const lastPage = 199;
const maxPageSize = 50;
const auditFields = 'created_at,administrator,entity_type,action';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function pagination(url) {
  const params = new URL(url).searchParams;
  for (const [name, value] of params) {
    if (!['page', 'limit'].includes(name) || params.getAll(name).length !== 1 || !/^[0-9]{1,3}$/.test(value)) return null;
  }
  const page = Number(params.get('page') ?? 0);
  const limit = Number(params.get('limit') ?? 10);
  if (page > lastPage || limit < 1 || limit > maxPageSize) return null;
  return { page, limit };
}

export function createAuditHandler({ supabaseUrl, publicKey, serviceKey, allowedOrigins, fetcher = fetch }) {
  const origins = new Set(allowedOrigins.split(',').map((origin) => origin.trim()).filter(Boolean));

  async function read(path, headers, params) {
    const url = new URL(path, supabaseUrl);
    if (params) url.search = new URLSearchParams(params).toString();
    return fetcher(url, { method: 'GET', headers, redirect: 'error' });
  }

  return async (request) => {
    const origin = request.headers.get('Origin');
    const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
    function reply(status, body) {
      return body ? Response.json(body, { status, headers }) : new Response(null, { status, headers });
    }

    if (!origin || origin === 'null' || !origins.has(origin)) return reply(403, { error: 'Origen no autorizado.' });
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'authorization, apikey, x-client-info, content-type';

    if (request.method === 'OPTIONS' && request.headers.get('Access-Control-Request-Method') === 'GET') return reply(204);
    if (request.method !== 'GET') {
      headers.Allow = 'GET, OPTIONS';
      return reply(405, { error: 'Método no permitido.' });
    }

    const authorization = request.headers.get('Authorization') ?? '';
    if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/i.test(authorization)) return reply(401, { error: 'Sesión inválida.' });
    const options = pagination(request.url);
    if (!options) return reply(400, { error: 'Paginación inválida.' });

    try {
      if (!supabaseUrl || !publicKey || !serviceKey) throw new Error('Configuración incompleta');
      const caller = { apikey: publicKey, Authorization: authorization };
      const identity = await read('/auth/v1/user', caller);
      if ([400, 401, 403].includes(identity.status)) return reply(401, { error: 'Sesión inválida.' });
      if (!identity.ok) throw new Error('Auth no disponible');
      const user = await identity.json();
      if (typeof user?.id !== 'string' || !uuid.test(user.id) || user.is_anonymous === true) return reply(401, { error: 'Sesión inválida.' });

      const profile = await read('/rest/v1/perfiles', caller, {
        select: 'rol,activo', user_id: `eq.${user.id}`, limit: '1',
      });
      if (!profile.ok) throw new Error('No se pudo consultar el perfil');
      const [account] = await profile.json();
      if (account?.rol !== 'admin' || account.activo !== true) return reply(403, { error: 'Acceso administrativo requerido.' });

      const { page, limit } = options;
      const audit = await read('/rest/v1/admin_audit_log', { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }, {
        select: auditFields, order: 'created_at.desc,id.desc', offset: String(page * limit), limit: String(limit + 1),
      });
      if (!audit.ok) throw new Error('No se pudo consultar la bitácora');
      const rows = await audit.json();
      const items = rows.slice(0, limit).map(({ created_at, administrator, entity_type, action }) => ({
        created_at, administrator, entity_type, action,
      }));
      return reply(200, { items, hasNext: page < lastPage && rows.length > limit });
    } catch {
      return reply(503, { error: 'No pudimos consultar la bitácora.' });
    }
  };
}
