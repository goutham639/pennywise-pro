import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith('https://') &&
    !supabaseUrl.includes('YOUR_PROJECT_REF') &&
    !supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY'),
);

export interface RecoveryHashState {
  isRecovery: boolean;
  hasError: boolean;
}

export function parseRecoveryHash(hash: string): RecoveryHashState {
  if (!hash || hash.length <= 1) {
    return { isRecovery: false, hasError: false };
  }
  const normalized = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(normalized);
  const hasError = params.has('error_description');
  const isRecovery = !hasError && params.get('type') === 'recovery';
  return { isRecovery, hasError };
}

// Capture hash flags synchronously before createClient()'s detectSessionInUrl clears window.location.hash
export const initialRecoveryHashState: RecoveryHashState = parseRecoveryHash(
  typeof window !== 'undefined' ? window.location.hash : '',
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
