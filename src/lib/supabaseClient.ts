import { createClient, type AuthChangeEvent, type Session, type User } from '@supabase/supabase-js';

/**
 * Supabase Project Connection Variables
 * ---------------------------------------------------------------------------
 * Replace these defaults later or override them via `.env`:
 *   VITE_SUPABASE_URL=https://<your-project>.supabase.co
 *   VITE_SUPABASE_ANON_KEY=<your-publishable-or-anon-key>
 *   VITE_SUPABASE_STORAGE_BUCKET=app-files
 *
 * Note: If a REST endpoint ending in `/rest/v1/` is provided, it is
 * automatically normalized to the root project URL required by supabase-js.
 */
const RAW_SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://yytrogtufgogzrxpwrxg.supabase.co/rest/v1/';

export const SUPABASE_URL = RAW_SUPABASE_URL
  .trim()
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/+$/, '');

export const SUPABASE_ANON_KEY = (
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_hxzDEd17MFoBRy8F8w2cxg_UD4t0j2U'
).trim();

export const SUPABASE_STORAGE_BUCKET = (
  import.meta.env.VITE_SUPABASE_STORAGE_BUCKET || 'app-files'
).trim();

export const SUPABASE_OAUTH_CALLBACK_URL = SUPABASE_URL ? `${SUPABASE_URL}/auth/v1/callback` : '';

export const GOOGLE_OAUTH_CLIENT_ID = (
  import.meta.env.VITE_GOOGLE_CLIENT_ID || ''
).trim();

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
  },
});

export interface SupabaseAuthProviderSettings {
  reachable: boolean;
  emailEnabled: boolean;
  googleEnabled: boolean;
}

/**
 * Checks live Supabase Auth provider settings (`GET /auth/v1/settings`) so we never
 * redirect the browser to a broken `/auth/v1/authorize` error JSON page when Google is disabled.
 */
export async function getSupabaseAuthSettings(): Promise<SupabaseAuthProviderSettings> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return { reachable: false, emailEnabled: false, googleEnabled: false };
  }
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_ANON_KEY },
    });
    if (!res.ok) {
      return { reachable: false, emailEnabled: false, googleEnabled: false };
    }
    const json = (await res.json()) as {
      external?: { email?: boolean; google?: boolean };
    };
    return {
      reachable: true,
      emailEnabled: Boolean(json?.external?.email),
      googleEnabled: Boolean(json?.external?.google),
    };
  } catch {
    return { reachable: false, emailEnabled: false, googleEnabled: false };
  }
}

export interface SignUpWithEmailParams {
  email: string;
  password: string;
  fullName?: string;
  department?: string;
  jobTitle?: string;
  redirectTo?: string;
}

/**
 * Registers a user via Supabase Auth.
 * If email confirmation is enabled in Supabase, `data.session` is `null`:
 * callers MUST NOT redirect to the dashboard and must ask the user to confirm their email.
 */
export async function signUpWithEmail({
  email,
  password,
  fullName,
  department,
  jobTitle,
  redirectTo,
}: SignUpWithEmailParams) {
  const cleanEmail = email.trim().toLowerCase();
  return supabase.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      emailRedirectTo:
        redirectTo || (typeof window !== 'undefined' ? window.location.origin : undefined),
      data: {
        full_name: fullName?.trim() || cleanEmail.split('@')[0],
        department: department?.trim() || 'Operations',
        job_title: jobTitle?.trim() || 'Staff Member',
      },
    },
  });
}

/**
 * Signs in an existing confirmed user via Supabase Email & Password Auth.
 */
export async function signInWithEmail(email: string, password: string) {
  return supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
}

/**
 * Resends the account confirmation email for an unconfirmed Supabase signup.
 */
export async function resendConfirmationEmail(email: string) {
  return supabase.auth.resend({
    type: 'signup',
    email: email.trim().toLowerCase(),
    options: {
      emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
    },
  });
}

/**
 * Sends a Supabase password reset email.
 */
export async function resetPasswordWithSupabase(email: string) {
  return supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
  });
}

/**
 * Initiates Google OAuth login through Supabase Auth (`Continue with Google`).
 * Verifies that Google provider is enabled in Supabase first and handles iframe framing safely.
 */
export async function signInWithGoogle(redirectTo?: string): Promise<{
  data: { provider: 'google'; url: string | null };
  error: Error | null;
  requiresTopWindow?: boolean;
  providerDisabled?: boolean;
}> {
  const settings = await getSupabaseAuthSettings();
  if (settings.reachable && !settings.googleEnabled) {
    return {
      data: { provider: 'google', url: null },
      error: new Error(
        'Google OAuth is not enabled in your Supabase project yet. Add your Google Client ID & Client Secret in Supabase Dashboard -> Authentication -> Sign In / Providers -> Google.'
      ),
      providerDisabled: true,
    };
  }

  const targetUrl =
    redirectTo || (typeof window !== 'undefined' ? window.location.origin : undefined);
  const isIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: targetUrl,
      skipBrowserRedirect: isIframe,
      queryParams: {
        access_type: 'offline',
        prompt: 'consent',
      },
    },
  });

  if (error) {
    return {
      data: { provider: 'google', url: null },
      error: new Error(error.message),
      providerDisabled: /provider is not enabled|unsupported provider/i.test(error.message),
    };
  }

  return {
    data: { provider: 'google', url: data?.url || null },
    error: null,
    requiresTopWindow: isIframe && Boolean(data?.url),
  };
}

/**
 * Bridges a verified Google OAuth ID Token directly into Supabase Auth (`signInWithIdToken`).
 */
export async function signInWithGoogleIdToken(idToken: string, nonce?: string) {
  return supabase.auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
    ...(nonce ? { nonce } : {}),
  });
}

/**
 * Fetches the currently authenticated Supabase user via `supabase.auth.getUser()`.
 */
export async function getCurrentSupabaseUser(): Promise<User | null> {
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error) return null;
    return data.user ?? null;
  } catch {
    return null;
  }
}

/**
 * Returns the active Supabase session if signed in.
 */
export async function getSupabaseSession(): Promise<Session | null> {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    return data.session ?? null;
  } catch {
    return null;
  }
}

/**
 * Subscribes to Supabase auth state changes (`SIGNED_IN`, `SIGNED_OUT`, `TOKEN_REFRESHED`).
 */
export function subscribeSupabaseAuth(
  callback: (event: AuthChangeEvent, session: Session | null) => void
): () => void {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
  return () => data.subscription.unsubscribe();
}

/**
 * Signs out the active Supabase session cleanly.
 */
export async function signOutSupabase(): Promise<void> {
  try {
    await supabase.auth.signOut();
  } catch {
    // ignore sign-out error if offline
  }
}

export default supabase;
