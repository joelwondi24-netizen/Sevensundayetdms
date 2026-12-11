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

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
  },
});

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
 */
export async function signInWithGoogle(redirectTo?: string) {
  const targetUrl =
    redirectTo || (typeof window !== 'undefined' ? window.location.origin : undefined);
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: targetUrl,
      queryParams: {
        access_type: 'offline',
        prompt: 'consent',
      },
    },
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
