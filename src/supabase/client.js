import { createClient } from '@supabase/supabase-js';

let client;

function createPortalClient(auth) {
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anonKey } = import.meta.env;
  if (!url || !anonKey) throw new Error('Falta la configuración pública de Supabase.');
  return createClient(url, anonKey, { auth });
}

export function getSupabaseClient() {
  client ??= createPortalClient({ persistSession: true, autoRefreshToken: true, detectSessionInUrl: true });
  return client;
}

export function createPasswordClient() {
  return createPortalClient({
    storageKey: 'nexar-fidelizacion-password',
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  });
}

export function createPortalRecoveryClient() {
  return createPortalClient({
    storageKey: 'nexar-portal-recovery',
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  });
}
