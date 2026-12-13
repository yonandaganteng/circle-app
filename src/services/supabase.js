import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

// Demo mode ONLY activates when VITE_SUPABASE_URL is completely empty
export const isDemoMode = !supabaseUrl;
export const isSupabaseConfigured = !isDemoMode;

let supabaseClient = null;
let supabaseInitError = null;

if (isSupabaseConfigured) {
  if (!supabaseAnonKey) {
    supabaseInitError = new Error(
      'VITE_SUPABASE_ANON_KEY belum diisi. Periksa Environment Variables.'
    );
  } else {
    try {
      supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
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
      });
    } catch (err) {
      supabaseInitError = err;
    }
  }
}

export const supabase = supabaseClient;
export const supabaseConfigError = supabaseInitError;

let inFlightAnonymousAuth = null;

/**
 * Ensures the browser has a valid Supabase Anonymous Auth session (auth.uid()).
 * Only returns null without error when Supabase env vars are genuinely empty.
 */
export async function ensureAnonymousAuth() {
  if (!isSupabaseConfigured) {
    return { user: null, session: null, error: null };
  }

  if (supabaseInitError || !supabase) {
    return {
      user: null,
      session: null,
      error:
        supabaseInitError ||
        new Error('Supabase client gagal diinisialisasi.'),
    };
  }

  if (inFlightAnonymousAuth) {
    return inFlightAnonymousAuth;
  }

  inFlightAnonymousAuth = (async () => {
    try {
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

      const user = signInData?.user || signInData?.session?.user || null;
      if (!user) {
        return {
          user: null,
          session: null,
          error: new Error(
            'Supabase signInAnonymously tidak mengembalikan data user.'
          ),
        };
      }

      return {
        user,
        session: signInData?.session || null,
        error: null,
      };
    } catch (err) {
      return {
        user: null,
        session: null,
        error: err instanceof Error ? err : new Error(String(err)),
      };
    } finally {
      inFlightAnonymousAuth = null;
    }
  })();

  return inFlightAnonymousAuth;
}
