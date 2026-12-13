import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

const hasPlaceholderValues =
  !supabaseUrl ||
  !supabaseAnonKey ||
  supabaseUrl.includes('your-project-id') ||
  supabaseAnonKey.includes('your-supabase-anon-key');

export const isSupabaseConfigured = !hasPlaceholderValues;

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;

/**
 * Ensures the browser has a valid Supabase Anonymous Auth session (auth.uid()).
 * Falls back cleanly when Supabase env keys are not configured.
 */
export async function ensureAnonymousAuth() {
  if (!supabase) {
    return { user: null, session: null, error: null };
  }

  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError) {
    return { user: null, session: null, error: sessionError };
  }

  if (sessionData?.session?.user) {
    return {
      user: sessionData.session.user,
      session: sessionData.session,
      error: null,
    };
  }

  const { data: signInData, error: signInError } =
    await supabase.auth.signInAnonymously();

  if (signInError) {
    return { user: null, session: null, error: signInError };
  }

  return {
    user: signInData?.user || signInData?.session?.user || null,
    session: signInData?.session || null,
    error: null,
  };
}
