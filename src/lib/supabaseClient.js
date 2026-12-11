// Clean JS entry module re-exporting Supabase client & Google/Email Auth helpers
export {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  SUPABASE_STORAGE_BUCKET,
  isSupabaseConfigured,
  supabase,
  signInWithGoogle,
  signUpWithEmail,
  signInWithEmail,
  resendConfirmationEmail,
  resetPasswordWithSupabase,
  getCurrentSupabaseUser,
  getSupabaseSession,
  subscribeSupabaseAuth,
  signOutSupabase,
  default,
} from './supabaseClient.ts';
