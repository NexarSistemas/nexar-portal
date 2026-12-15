import { logoLimit, validLogo } from './logo.js';

const supabase = Deno.env.get('SUPABASE_URL');
const publicOrigin = Deno.env.get('FIDELIZACION_STORAGE_PUBLIC_URL') || supabase;
const publicKey = Deno.env.get('SUPABASE_ANON_KEY');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const colors = new Set(['#183e34', '#234652', '#684a36']);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, x-client-info, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

const response = (status: number) => new Response(null, { status, headers: cors });

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return response(204);
  if (request.method !== 'POST') return response(405);
  if (!supabase || !publicKey || !serviceKey) return response(503);
  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return response(401);

  const objectLimit = logoLimit + 16384;
  const body = request.body?.getReader();
  if (!body) return response(400);

  try {
    const clientHeaders = { apikey: publicKey, Authorization: authorization };
    const user = await fetch(`${supabase}/auth/v1/user`, { headers: clientHeaders });
    if (!user.ok) return response(401);

    const { id } = await user.json();
    const parts: BlobPart[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await body.read();
      if (done) break;
      size += value.byteLength;
      if (size > objectLimit) {
        await body.cancel();
        return response(413);
      }
      parts.push(value);
    }
    let form: FormData;
    try {
      form = await new Response(new Blob(parts), {
        headers: { 'content-type': request.headers.get('content-type') ?? '' },
      }).formData();
    } catch {
      return response(400);
    }
    const name = form.get('nombre');
    const color = form.get('color');
    const logo = form.get('logo');
    const selected = form.get('tenant_id');
    if (typeof name !== 'string' || !name.trim() || Array.from(name.trim()).length > 50 ||
        (selected !== null && (typeof selected !== 'string' || !uuid.test(selected) || form.getAll('tenant_id').length !== 1)) ||
        /[\p{Cc}]/u.test(name) || (color !== null && (typeof color !== 'string' || !colors.has(color)))) {
      return response(400);
    }

    const staffUrl = new URL('/rest/v1/fidelizacion_staff', supabase);
    staffUrl.search = new URLSearchParams({
      user_id: `eq.${id}`, activo: 'eq.true', 'tenant.activo': 'eq.true',
      select: 'rol,tenant:fidelizacion_tenants!inner(id,activo)', limit: '2',
    }).toString();
    if (selected !== null) staffUrl.searchParams.set('tenant_id', `eq.${selected}`);
    const staff = await fetch(staffUrl, { headers: clientHeaders });
    if (!staff.ok) return response(502);
    const memberships = await staff.json();
    if (memberships.length !== 1 || memberships[0]?.rol !== 'admin') return response(403);
    const tenantId = memberships[0].tenant.id;

    const serviceHeaders = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
    let logoUrl = null;
    if (logo !== null) {
      if (!(logo instanceof File) || logo.type !== 'image/png' || logo.size > logoLimit ||
          !await validLogo(await logo.arrayBuffer())) return response(400);
      const origin = new URL(publicOrigin!);
      if (origin.protocol !== 'https:' || origin.username || origin.password) return response(503);
      const path = `fidelizacion-logos/negocios/${tenantId}/${crypto.randomUUID()}.png`;
      logoUrl = new URL(`/storage/v1/object/public/${path}`, origin).href;
      const upload = await fetch(`${supabase}/storage/v1/object/${path}`, {
        method: 'POST',
        headers: { ...serviceHeaders, 'content-type': 'image/png', 'cache-control': 'max-age=3600' },
        body: logo,
      });
      if (!upload.ok) return response(502);
    }

    const update = await fetch(`${supabase}/rest/v1/rpc/fidelizacion_guardar_identidad_negocios`, {
      method: 'POST',
      headers: { ...serviceHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({
        p_usuario: id, p_tenant: tenantId, p_nombre: name.trim(),
        p_color: color, p_logo_url: logoUrl,
      }),
    });
    if (!update.ok) {
      const error = await update.json().catch(() => ({}));
      if (error.code === '42501') return response(403);
      if (error.code === '22023') return response(400);
      return response(502);
    }
    return new Response('{}', { headers: { ...cors, 'content-type': 'application/json' } });
  } catch {
    return response(502);
  }
});
