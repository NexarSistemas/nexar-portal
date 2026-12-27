import { createAuditHandler } from './handler.js';

Deno.serve(createAuditHandler({
  supabaseUrl: Deno.env.get('SUPABASE_URL'),
  publicKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  allowedOrigins: Deno.env.get('ADMIN_AUDIT_ALLOWED_ORIGINS') ?? '',
}));
