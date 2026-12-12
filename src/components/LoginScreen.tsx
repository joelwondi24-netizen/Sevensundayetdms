import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Fingerprint,
  Globe,
  KeyRound,
  LogIn,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UserPlus,
} from 'lucide-react';
import { ApiError, api } from '../api';
import { LanguageSwitcher, useI18n } from '../i18n/I18nProvider';
import { PasswordInput } from './PasswordInput';
import {
  getFirebaseAuthorizedOriginStatus,
  signInWithCorporateGooglePopup,
} from '../lib/firebase';
import {
  SUPABASE_OAUTH_CALLBACK_URL,
  getSupabaseAuthSettings,
  resendConfirmationEmail,
  resetPasswordWithSupabase,
  signInWithEmail,
  signInWithGoogle,
  signInWithGoogleIdToken,
  signUpWithEmail,
} from '../lib/supabaseClient.js';
import type {
  AuthSessionResponse,
  CompanySettings,
  PlatformConfig,
  TenantRecord,
} from '../types';
import type { AppLang } from '../utils/ethiopianCalendar';

interface LoginScreenProps {
  company: CompanySettings | null;
  onLogin: (auth: AuthSessionResponse) => void;
  tenants?: TenantRecord[];
  activeTenantId?: number;
  onSelectTenant?: (id: number) => void;
  lang?: AppLang;
  onChangeLang?: (lang: AppLang) => void;
  platformConfig?: PlatformConfig;
  onOpenDownloadCenter?: () => void;
}

const BIOMETRIC_LOCAL_DEVICE_KEY = 'seven_sunday_biometric_device_id';

function base64UrlToUint8Array(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const b64 = (base64url + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const buf = new ArrayBuffer(raw.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

const LAST_LOGIN_EMAIL_KEY = 'ss_etms_last_email';

function loadLastLoginEmail(): string {
  try {
    return localStorage.getItem(LAST_LOGIN_EMAIL_KEY) || '';
  } catch {
    return '';
  }
}

function saveLastLoginEmail(email: string) {
  try {
    const clean = email.trim().toLowerCase();
    if (clean) localStorage.setItem(LAST_LOGIN_EMAIL_KEY, clean);
  } catch {
    // ignore storage errors
  }
}

function deriveNameHint(email: string): string {
  const local = String(email || '').split('@')[0] || '';
  return local
    .replace(/[._-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  company,
  onLogin,
  tenants = [],
  activeTenantId = 1,
  onSelectTenant,
  lang = 'en',
  onChangeLang,
  platformConfig,
  onOpenDownloadCenter,
}) => {
  const { t, dir } = useI18n();
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState(() => loadLastLoginEmail());
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [saveIfNew, setSaveIfNew] = useState(false);
  const [unregisteredOffer, setUnregisteredOffer] = useState<{
    email: string;
    fullName: string;
  } | null>(null);

  // Registration fields
  const [regFullName, setRegFullName] = useState('');
  const [regEmail, setRegEmail] = useState(() => loadLastLoginEmail());
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);
  const [regDepartment, setRegDepartment] = useState('Operations');
  const [regJobTitle, setRegJobTitle] = useState('Staff Member');
  const [regCompanyCode, setRegCompanyCode] = useState('');
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(null);
  const [resendingConfirmation, setResendingConfirmation] = useState(false);

  // Corporate Google Sign-In inline prompt & Supabase OAuth top-window state
  const [googlePromptOpen, setGooglePromptOpen] = useState(false);
  const [googleIdToken, setGoogleIdToken] = useState('');
  const [supabaseGoogleEnabled, setSupabaseGoogleEnabled] = useState<boolean | null>(null);
  const [supabaseGoogleOAuthUrl, setSupabaseGoogleOAuthUrl] = useState<string | null>(null);

  // MFA challenge state
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [mfaEmail, setMfaEmail] = useState('');
  const [mfaCode, setMfaCode] = useState('');

  // Password recovery state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');

  const [bootstrap, setBootstrap] = useState<{
    hasUsers: boolean;
    userCount: number;
    hasBiometrics: boolean;
    googleConfigured?: boolean;
    firebaseConfigured?: boolean;
  }>({ hasUsers: true, userCount: 0, hasBiometrics: false, googleConfigured: false, firebaseConfigured: true });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    // Capture OAuth redirect errors returned in query string or URL hash cleanly
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const oauthErr =
        searchParams.get('error_description') ||
        hashParams.get('error_description') ||
        searchParams.get('error') ||
        hashParams.get('error');
      if (oauthErr) {
        setError(decodeURIComponent(oauthErr.replace(/\+/g, ' ')));
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    } catch {
      // ignore URL parsing errors
    }

    void getSupabaseAuthSettings().then((s) => {
      if (s.reachable) setSupabaseGoogleEnabled(s.googleEnabled);
    });

    api
      .get<{
        hasUsers: boolean;
        userCount: number;
        hasBiometrics: boolean;
        googleConfigured?: boolean;
        firebaseConfigured?: boolean;
      }>('/api/auth/bootstrap-status')
      .then((res) => {
        setBootstrap(res);
        if (!res.hasUsers) {
          setAuthTab('register');
        }
      })
      .catch(() => {
        // ignore transient boot status failure
      });

    const onSbBridgeErr = (evt: Event) => {
      const msg = (evt as CustomEvent<string>).detail;
      if (msg) setError(msg);
    };
    window.addEventListener('sevensunday:supabase-auth-error', onSbBridgeErr);
    return () => window.removeEventListener('sevensunday:supabase-auth-error', onSbBridgeErr);
  }, []);

  const switchAuthTab = (target: 'login' | 'register') => {
    setError(null);
    setInfoMsg(null);
    setUnregisteredOffer(null);
    if (target === 'register') {
      if (!regEmail.trim() && email.trim()) setRegEmail(email.trim());
      if (!regPassword && password) setRegPassword(password);
      if (!regFullName.trim() && email.trim()) setRegFullName(deriveNameHint(email));
    } else {
      if (!email.trim() && regEmail.trim()) setEmail(regEmail.trim());
      if (!password && regPassword) setPassword(regPassword);
    }
    setAuthTab(target);
  };

  const handlePasswordSubmit = async (e: React.FormEvent, forceSaveAndEnter = false) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfoMsg(null);
    setPendingConfirmationEmail(null);
    const cleanEmail = email.trim().toLowerCase();
    const shouldSave = forceSaveAndEnter || saveIfNew;
    try {
      // 1. Primary Supabase Auth Sign-In when online and not using local save-and-enter quick create
      if (navigator.onLine && !forceSaveAndEnter) {
        const { data: sbData, error: sbError } = await signInWithEmail(cleanEmail, password);
        if (!sbError && sbData.session?.access_token) {
          const auth = await api.post<AuthSessionResponse>('/api/auth/supabase', {
            access_token: sbData.session.access_token,
            tenant_id: activeTenantId,
          });
          saveLastLoginEmail(cleanEmail);
          setUnregisteredOffer(null);
          onLogin(auth);
          return;
        }
        if (sbError && /email not confirmed/i.test(sbError.message)) {
          setPendingConfirmationEmail(cleanEmail);
          setInfoMsg('Check your email and confirm your account before signing in.');
          return;
        }
      }

      // 2. Fallback to Corporate SQLite / Local Workspace Auth (supports offline & existing accounts)
      const auth = await api.post<AuthSessionResponse>('/api/auth/login', {
        email: cleanEmail,
        password,
        tenant_id: activeTenantId,
        ...(shouldSave
          ? {
              save_and_enter: true,
              full_name: unregisteredOffer?.fullName.trim() || deriveNameHint(cleanEmail),
            }
          : {}),
      });
      if (auth.mfa_required && auth.mfa_challenge_token) {
        setMfaChallengeToken(auth.mfa_challenge_token);
        setMfaEmail(auth.email || cleanEmail);
        setMfaCode('');
        return;
      }
      saveLastLoginEmail(cleanEmail);
      setUnregisteredOffer(null);
      onLogin(auth);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACCOUNT_NOT_FOUND') {
        const matched = (err.details?.matched_employee as { full_name?: string } | null | undefined) || null;
        setUnregisteredOffer({
          email: cleanEmail,
          fullName: matched?.full_name || deriveNameHint(cleanEmail),
        });
        setError(err.message);
      } else {
        setUnregisteredOffer(null);
        setError(err instanceof Error ? err.message : 'Sign-in failed');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleMfaVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaChallengeToken) return;
    setLoading(true);
    setError(null);
    try {
      const auth = await api.post<AuthSessionResponse>('/api/auth/mfa/verify-login', {
        mfa_challenge_token: mfaChallengeToken,
        code: mfaCode.trim(),
        tenant_id: activeTenantId,
      });
      if (auth.user?.email) saveLastLoginEmail(auth.user.email);
      onLogin(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA verification failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfoMsg(null);
    setPendingConfirmationEmail(null);
    const cleanEmail = regEmail.trim().toLowerCase();
    const cleanName = regFullName.trim() || deriveNameHint(cleanEmail);
    try {
      if (regPassword.trim().length < 8 || !/[A-Za-z]/.test(regPassword) || !/[0-9]/.test(regPassword)) {
        throw new Error('Password must be at least 8 characters long and include both a letter and a number.');
      }
      if (regConfirmPassword && regPassword !== regConfirmPassword) {
        throw new Error('Password and Confirm Password do not match.');
      }
      if (!bootstrap.hasUsers && regCompanyCode.trim().length > 0 && regCompanyCode.trim().length < 4) {
        throw new Error('Company Security Code must be at least 4 characters (or leave blank to skip device lock).');
      }

      // 1. Register with Supabase Auth
      const { data: sbData, error: sbErr } = await signUpWithEmail({
        email: cleanEmail,
        password: regPassword,
        fullName: cleanName,
        department: regDepartment.trim() || 'Operations',
        jobTitle: regJobTitle.trim() || 'Staff Member',
      });

      if (sbErr) {
        throw new Error(sbErr.message || 'Supabase account registration failed.');
      }

      // 2. CRITICAL AUTH GUARD: If data.session is null, DO NOT redirect to the dashboard.
      // Ask the user to check their email and confirm their account first.
      if (!sbData.session) {
        saveLastLoginEmail(cleanEmail);
        setPendingConfirmationEmail(cleanEmail);
        setEmail(cleanEmail);
        setRegPassword('');
        setRegConfirmPassword('');
        setInfoMsg(`Account created for ${cleanEmail}. Check your email and confirm your account before signing in.`);
        return;
      }

      // 3. Session exists immediately (email confirmation disabled): bridge into workspace
      const auth = await api.post<AuthSessionResponse>('/api/auth/supabase', {
        access_token: sbData.session.access_token,
        tenant_id: activeTenantId,
      });
      saveLastLoginEmail(cleanEmail);
      window.dispatchEvent(new Event('sevensunday:device-security-changed'));
      onLogin(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    const target = (pendingConfirmationEmail || email || regEmail).trim().toLowerCase();
    if (!target) return;
    setResendingConfirmation(true);
    setError(null);
    try {
      const { error: resendErr } = await resendConfirmationEmail(target);
      if (resendErr) throw resendErr;
      setInfoMsg(`Confirmation link re-sent to ${target}. Please check your inbox and spam folder.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend confirmation email.');
    } finally {
      setResendingConfirmation(false);
    }
  };

  const handleContinueWithGoogle = async () => {
    setLoading(true);
    setError(null);
    setInfoMsg(null);
    setSupabaseGoogleOAuthUrl(null);
    try {
      const oauthRes = await signInWithGoogle(window.location.origin);
      if (oauthRes.providerDisabled) {
        setSupabaseGoogleEnabled(false);
        if (bootstrap.firebaseConfigured !== false) {
          await handleFirebaseGooglePopup();
          return;
        }
        throw new Error(
          `Enable Google OAuth in Supabase Dashboard -> Authentication -> Providers -> Google (Callback URL: ${SUPABASE_OAUTH_CALLBACK_URL}).`
        );
      }
      if (oauthRes.error) {
        throw oauthRes.error;
      }
      setSupabaseGoogleEnabled(true);
      if (oauthRes.requiresTopWindow && oauthRes.data.url) {
        setSupabaseGoogleOAuthUrl(oauthRes.data.url);
        setInfoMsg('Preview is embedded in a frame. Click "Open Google Sign-In Window" below to complete Supabase Google OAuth.');
        return;
      }
      setInfoMsg('Redirecting to Google sign-in...');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google OAuth sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleFirebaseGooglePopup = async () => {
    setLoading(true);
    setError(null);
    setInfoMsg(null);
    try {
      const popupResult = await signInWithCorporateGooglePopup();
      // If Supabase Google OAuth is enabled, mirror the Google ID Token into Supabase Auth too
      if (popupResult.googleOAuthIdToken && supabaseGoogleEnabled) {
        await signInWithGoogleIdToken(popupResult.googleOAuthIdToken).catch(() => null);
      }
      const authRes = await api.post<AuthSessionResponse>('/api/auth/google', {
        firebase_id_token: popupResult.firebaseIdToken,
        id_token: popupResult.googleOAuthIdToken || undefined,
        tenant_id: activeTenantId,
      });
      onLogin(authRes);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      if (code === 'auth/unauthorized-domain') {
        const domainStatus = getFirebaseAuthorizedOriginStatus();
        setError(
          `Supabase Google OAuth is not enabled yet (add Client ID & Client Secret in Supabase -> Authentication -> Providers -> Google with Callback URL ${SUPABASE_OAUTH_CALLBACK_URL}), and domain "${domainStatus.currentOriginHost || 'current origin'}" is not authorized in Firebase Console.`
        );
      } else if (code === 'auth/popup-blocked') {
        setInfoMsg('Popup was blocked by your browser. Allow popups or paste a verified Google OAuth token below.');
        setGooglePromptOpen(true);
      } else if (code === 'auth/popup-closed-by-user') {
        setInfoMsg('Google Sign-In window closed before completion.');
      } else {
        setError(err instanceof Error ? err.message : 'Corporate Google sign-in failed');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!googleIdToken.trim()) {
      setError('Paste a verified Google OAuth ID Token issued for your corporate account.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const auth = await api.post<AuthSessionResponse>('/api/auth/google', {
        id_token: googleIdToken.trim(),
        tenant_id: activeTenantId,
      });
      onLogin(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Corporate Google sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfoMsg(null);
    const cleanEmail = resetEmail.trim().toLowerCase();
    try {
      const { error: sbResetErr } = await resetPasswordWithSupabase(cleanEmail);
      if (!sbResetErr) {
        setInfoMsg(`Password reset email sent to ${cleanEmail}. Check your inbox to set a new password.`);
      }
      const res = await api
        .post<{ ok: boolean; delivered: boolean; message: string }>(
          '/api/auth/password-reset/request',
          { email: cleanEmail }
        )
        .catch(() => null);
      if (res?.delivered) {
        setInfoMsg(res.message || 'Recovery code sent. Enter the code below.');
        setResetStep('confirm');
      } else if (sbResetErr) {
        throw sbResetErr;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send password recovery email');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfoMsg(null);
    try {
      const res = await api.post<{ ok: boolean; message: string }>('/api/auth/password-reset/confirm', {
        token: resetToken.trim(),
        new_password: resetNewPassword,
      });
      setInfoMsg(res.message || 'Password updated cleanly. Sign in with your new password.');
      setForgotOpen(false);
      setResetStep('request');
      setResetToken('');
      setResetNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset confirmation failed');
    } finally {
      setLoading(false);
    }
  };

  const handleBiometricSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      const ch = await api.post<{
        challenge: string;
        credentials: Array<{ credential_id: string; device_label: string; auth_type: string }>;
      }>('/api/auth/biometric/challenge', {
        email: email.trim() || undefined,
      });

      const localDeviceCred = (() => {
        try {
          return localStorage.getItem(BIOMETRIC_LOCAL_DEVICE_KEY) || '';
        } catch {
          return '';
        }
      })();

      let matchedCredId = '';

      if (window.PublicKeyCredential && navigator.credentials?.get && ch.credentials.length > 0) {
        try {
          const allowCredentials = ch.credentials
            .filter((c) => !c.credential_id.startsWith('dev-key-'))
            .map((c) => ({
              id: base64UrlToUint8Array(c.credential_id),
              type: 'public-key' as const,
            }));

          if (allowCredentials.length > 0) {
            const assertion = (await navigator.credentials.get({
              publicKey: {
                challenge: base64UrlToUint8Array(ch.challenge),
                allowCredentials,
                userVerification: 'preferred',
                timeout: 45000,
              },
            })) as PublicKeyCredential | null;
            if (assertion?.id) {
              matchedCredId = assertion.id;
            }
          }
        } catch {
          // Fall through to enrolled device credential if iframe blocks WebAuthn prompt
        }
      }

      if (!matchedCredId && localDeviceCred && ch.credentials.some((c) => c.credential_id === localDeviceCred)) {
        matchedCredId = localDeviceCred;
      }

      if (!matchedCredId) {
        throw new Error(
          'No enrolled Fingerprint / Face ID credential matched this device. Sign in with your corporate email first and enroll under Synchronization Center → Biometric Security.'
        );
      }

      const auth = await api.post<AuthSessionResponse>('/api/auth/biometric/verify', {
        credential_id: matchedCredId,
        tenant_id: activeTenantId,
      });
      onLogin(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Biometric authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const logoSrc =
    company?.logo_data && company.logo_data.startsWith('data:')
      ? company.logo_data
      : '/assets/aistudio/Seven_Sunday_Logo_2_desktop_addf2fa7.png';

  const activeTenants = tenants.filter((t) => t.status === 'Active');
  const availableDepts = String(
    company?.departments || 'Operations, HR, Secretary, Finance, Inventory, Procurement, Sales & CRM'
  )
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean);

  return (
    <div dir={dir} className="min-h-screen bg-[#18243A] dark:bg-slate-950 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-[#FFFFFF] dark:bg-slate-900 border-t-4 border-t-[#087CEB] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl">
        {/* Top utility language bar */}
        <div className="flex justify-end mb-2">
          <LanguageSwitcher compact />
        </div>

        {/* Brand Header */}
        <div className="flex flex-col items-center text-center mb-5">
          <img
            src={logoSrc}
            alt="Seven Sunday Ethiopia"
            className="h-14 w-auto object-contain mb-3 bg-[#FFFFFF] rounded-lg px-2 py-1"
          />
          <h1 className="font-display text-xl font-bold text-[#172033] dark:text-white">
            {company?.company_name || platformConfig?.platform_title || 'Seven Sunday Manufacturing & Trading PLC'}
          </h1>
          <p className="text-xs font-semibold text-[#087CEB] mt-1">
            {company?.slogan || 'The Home of quality product'} ·{' '}
            {company?.secondary_slogan || 'Together for a Stronger and Better Tomorrow'}
          </p>
        </div>

        {/* Role-Based Access & Encrypted Sync Heading */}
        <div className="mb-4 p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-center space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#172033] dark:text-white">
            <ShieldCheck className="w-4 h-4 text-[#087CEB]" />
            <span>{t('auth.welcome', 'Role-Based Access & Encrypted Sync')}</span>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
            {!bootstrap.hasUsers
              ? t('auth.firstAdminHint')
              : 'Sign in with your verified corporate credentials. Super Administrators manage roles, departments, 2FA, and permissions directly inside Company Administration.'}
          </p>
        </div>

        {platformConfig?.login_notice && platformConfig.login_notice.trim() && (
          <div className="mb-4 px-3.5 py-2.5 text-xs font-medium text-[#18243A] dark:text-sky-200 bg-[#EAF4FF] dark:bg-slate-800 border border-[#087CEB]/30 rounded-lg text-center">
            {platformConfig.login_notice}
          </div>
        )}

        {/* Tenant Workspace + Language Selector */}
        {(activeTenants.length > 0 || onChangeLang) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-4 items-end">
            {activeTenants.length > 0 && onSelectTenant && (
              <div>
                <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  <Building2 className="w-3 h-3 text-[#087CEB]" />
                  <span>Tenant Workspace</span>
                </label>
                <select
                  value={activeTenantId}
                  onChange={(e) => onSelectTenant(Number(e.target.value))}
                  className="w-full px-2.5 py-2 text-xs font-semibold bg-[#F8FAFC] dark:bg-slate-800 text-[#172033] dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                >
                  {activeTenants.map((tItem) => (
                    <option key={tItem.id} value={tItem.id}>
                      {tItem.brand_name} ({tItem.tenant_code})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                <Globe className="w-3 h-3 text-[#087CEB]" />
                <span>{t('app.language', 'Language')}</span>
              </label>
              <LanguageSwitcher />
            </div>
          </div>
        )}

        {/* Primary Corporate Google Account Sign-In + Biometric Unlock */}
        {!mfaChallengeToken && !forgotOpen && (
          <div className="space-y-2.5 mb-4">
            {!googlePromptOpen ? (
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  void handleContinueWithGoogle();
                }}
                className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-bold text-[#172033] dark:text-white bg-white dark:bg-slate-800 hover:bg-[#EAF4FF] dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 hover:border-[#087CEB] rounded-lg transition-colors shadow-sm"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>
            ) : (
              <form
                onSubmit={handleGoogleSignIn}
                className="p-3.5 rounded-xl bg-[#EAF4FF]/70 dark:bg-slate-800 border border-[#087CEB]/40 space-y-2.5"
              >
                <div className="flex items-center justify-between text-xs font-bold text-[#172033] dark:text-white">
                  <span>Verify Corporate Google Token</span>
                  <button
                    type="button"
                    onClick={() => setGooglePromptOpen(false)}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
                <input
                  type="text"
                  required
                  placeholder="Paste verified Google OAuth id_token"
                  value={googleIdToken}
                  onChange={(e) => setGoogleIdToken(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 text-[#172033] dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg"
                >
                  {loading ? 'Verifying with Google...' : 'Verify Token & Sign In'}
                </button>
              </form>
            )}

            {supabaseGoogleOAuthUrl && (
              <a
                href={supabaseGoogleOAuthUrl}
                target="_top"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-lg transition-colors"
              >
                Open Google Sign-In Window
              </a>
            )}

            {bootstrap.hasBiometrics && (
              <button
                type="button"
                disabled={loading}
                onClick={handleBiometricSignIn}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-[#18243A] dark:text-sky-200 bg-[#EAF4FF] dark:bg-slate-800 hover:bg-[#DBEAFE] border border-[#087CEB]/35 rounded-lg transition-colors"
              >
                <Fingerprint className="w-4 h-4 text-[#087CEB]" />
                <span>Sign In with Fingerprint / Face ID</span>
              </button>
            )}

            <p className="text-[11px] text-center text-slate-500 dark:text-slate-400 leading-snug">
              Mobile staff can enable Fingerprint / Face ID & 2FA Authenticator after signing in under Synchronization
              Center.
            </p>
          </div>
        )}

        {error && (
          <div className="mb-4 px-3.5 py-2.5 text-xs font-medium text-red-700 bg-red-50 dark:bg-red-950/60 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-lg space-y-2.5">
            <div>{error}</div>
            {unregisteredOffer && authTab === 'login' && (
              <div className="pt-2 border-t border-red-200/80 dark:border-red-800/80 space-y-2">
                <div>
                  <label className="block text-[11px] font-semibold text-[#172033] dark:text-slate-200 mb-1">
                    Full Name for New Account ({unregisteredOffer.email})
                  </label>
                  <input
                    type="text"
                    value={unregisteredOffer.fullName}
                    onChange={(e) =>
                      setUnregisteredOffer((prev) => (prev ? { ...prev, fullName: e.target.value } : prev))
                    }
                    placeholder="Full Name"
                    className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-900 text-[#172033] dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={(e) => void handlePasswordSubmit(e, true)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {loading ? 'Saving Account & Entering...' : 'Save This Email & Password and Enter'}
                </button>
              </div>
            )}
          </div>
        )}
        {infoMsg && (
          <div className="mb-4 px-3.5 py-2.5 text-xs font-medium text-sky-900 bg-sky-50 dark:bg-sky-950/60 dark:text-sky-200 border border-sky-200 dark:border-sky-800 rounded-lg flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#087CEB] shrink-0 mt-0.5" />
            <span>{infoMsg}</span>
          </div>
        )}

        {pendingConfirmationEmail && (
          <div className="mb-4 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-2.5">
            <div className="flex items-start gap-2.5">
              <MailCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                <div className="font-bold text-sm">Check your email and confirm your account</div>
                <p>
                  We sent a verification link to <span className="font-mono font-bold">{pendingConfirmationEmail}</span>.
                  Open your inbox and confirm your email before entering the dashboard.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={resendingConfirmation}
                onClick={() => void handleResendConfirmation()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18243A] bg-white hover:bg-emerald-100 border border-emerald-300 rounded-lg disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${resendingConfirmation ? 'animate-spin' : ''}`} />
                {resendingConfirmation ? 'Sending...' : 'Resend Confirmation Email'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingConfirmationEmail(null);
                  setAuthTab('login');
                  setEmail(pendingConfirmationEmail);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-lg"
              >
                <LogIn className="w-3.5 h-3.5" />
                Go to Sign In
              </button>
            </div>
          </div>
        )}

        {/* MFA Verification Step */}
        {mfaChallengeToken ? (
          <form onSubmit={handleMfaVerifySubmit} className="space-y-4">
            <div className="p-3 rounded-lg bg-[#EAF4FF] dark:bg-slate-800 border border-[#087CEB]/30 text-xs text-[#172033] dark:text-slate-200">
              <strong>2FA Authenticator Required</strong>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                Enter the 6-digit code from your authenticator app for <span className="font-mono">{mfaEmail}</span>.
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1">
                6-Digit Authenticator Code
              </label>
              <input
                type="text"
                required
                inputMode="numeric"
                maxLength={8}
                placeholder="123456"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                className="w-full px-3.5 py-2.5 text-center text-base font-mono tracking-widest text-[#172033] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setMfaChallengeToken(null);
                  setMfaCode('');
                  setError(null);
                }}
                className="px-4 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 py-2.5 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg"
              >
                {loading ? 'Verifying Code...' : 'Verify & Sign In'}
              </button>
            </div>
          </form>
        ) : forgotOpen ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#172033] dark:text-white">Corporate Password Recovery</h3>
              <button
                type="button"
                onClick={() => {
                  setForgotOpen(false);
                  setError(null);
                  setInfoMsg(null);
                }}
                className="text-xs font-semibold text-[#087CEB] hover:underline"
              >
                Back to Sign In
              </button>
            </div>

            {resetStep === 'request' ? (
              <form onSubmit={handleRequestReset} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1">
                    Corporate Email
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="user@sevensunday.com"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm text-[#172033] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg"
                >
                  {loading ? 'Dispatching Code...' : 'Send Recovery Code via Email'}
                </button>
                <button
                  type="button"
                  onClick={() => setResetStep('confirm')}
                  className="w-full text-xs text-slate-500 hover:text-[#087CEB]"
                >
                  Already have a recovery code? Enter it
                </button>
              </form>
            ) : (
              <form onSubmit={handleConfirmReset} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1">
                    Recovery Code (from email)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="32-character code"
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono text-[#172033] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1">
                    New Password (min. 8 chars, letters & numbers)
                  </label>
                  <PasswordInput
                    required
                    minLength={8}
                    placeholder="Enter new strong password"
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    visible={showResetPassword}
                    onVisibilityChange={setShowResetPassword}
                    showStrength
                    previewLabel="New Password Preview"
                    className="w-full px-3 py-2 text-sm text-[#172033] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg"
                >
                  {loading ? 'Updating Password...' : 'Reset Password'}
                </button>
              </form>
            )}
          </div>
        ) : (
          <>
            {/* Divider */}
            <div className="relative my-4 flex items-center justify-center">
              <div className="border-t border-slate-200 dark:border-slate-700 w-full" />
              <span className="bg-white dark:bg-slate-900 px-3 text-[10px] font-bold tracking-wider uppercase text-slate-400 whitespace-nowrap">
                OR CORPORATE EMAIL & PASSWORD
              </span>
              <div className="border-t border-slate-200 dark:border-slate-700 w-full" />
            </div>

            {/* Login vs Registration Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 mb-4 bg-[#F8FAFC] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => switchAuthTab('login')}
                className={`py-1.5 font-semibold rounded transition-colors ${
                  authTab === 'login'
                    ? 'bg-[#18243A] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#172033]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchAuthTab('register')}
                className={`py-1.5 font-semibold rounded transition-colors ${
                  authTab === 'register'
                    ? 'bg-[#18243A] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#172033]'
                }`}
              >
                Register Account
              </button>
            </div>

            {authTab === 'login' ? (
              <form onSubmit={(e) => void handlePasswordSubmit(e, false)} className="space-y-4">
                {!bootstrap.hasUsers && (
                  <div className="px-3 py-2 text-[11px] font-medium text-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-lg">
                    First-time setup: enter your email & password (min. 8 chars with letters + numbers) to save your Super Administrator account and enter directly.
                  </div>
                )}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300">
                      {t('auth.email', 'Corporate Email')}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const local = (email.split('@')[0] || 'user').trim().toLowerCase().replace(/\s+/g, '.');
                        setEmail(`${local}@sevensunday.com`);
                        if (unregisteredOffer) setUnregisteredOffer(null);
                      }}
                      className="text-[11px] font-semibold text-[#087CEB] hover:underline"
                    >
                      Use @sevensunday.com
                    </button>
                  </div>
                  <input
                    type="email"
                    required
                    placeholder="user@sevensunday.com"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (unregisteredOffer) setUnregisteredOffer(null);
                    }}
                    className="w-full px-3.5 py-2.5 text-sm text-[#172033] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300">
                      {t('auth.password', 'Password')}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotOpen(true);
                        setResetEmail(email);
                        setError(null);
                        setInfoMsg(null);
                      }}
                      className="text-[11px] font-semibold text-[#087CEB] hover:underline"
                    >
                      Forgot Password?
                    </button>
                  </div>
                  <PasswordInput
                    required
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    visible={showPassword}
                    onVisibilityChange={setShowPassword}
                    showStrength={!bootstrap.hasUsers || saveIfNew}
                    previewLabel="Password Preview"
                    className="w-full px-3.5 py-2.5 text-sm text-[#172033] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                  />
                </div>

                {bootstrap.hasUsers && (
                  <label className="flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={saveIfNew}
                      onChange={(e) => setSaveIfNew(e.target.checked)}
                      className="rounded border-slate-300 text-[#087CEB] focus:ring-[#087CEB]"
                    />
                    <span>If this email is new, save account with this password & sign in</span>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  {loading
                    ? t('common.loading', 'Signing In...')
                    : !bootstrap.hasUsers || saveIfNew
                    ? 'Save Email & Enter Platform'
                    : t('auth.signIn', 'Sign In to Platform')}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="space-y-3">
                {!bootstrap.hasUsers && (
                  <div className="px-3 py-2 text-[11px] font-medium text-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-lg">
                    <div className="font-bold mb-0.5">{t('auth.firstAdminSetup')}</div>
                    {t('auth.firstAdminHint')}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1">
                    {t('auth.fullName', 'Full Name')} *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Full Name"
                    value={regFullName}
                    onChange={(e) => setRegFullName(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm text-[#172033] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300">
                      {t('auth.email', 'Corporate Email')} *
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const fallbackName = regFullName.trim().toLowerCase().replace(/\s+/g, '.');
                        const local = (regEmail.split('@')[0] || fallbackName || 'user').trim().toLowerCase().replace(/\s+/g, '.');
                        setRegEmail(`${local}@sevensunday.com`);
                      }}
                      className="text-[11px] font-semibold text-[#087CEB] hover:underline"
                    >
                      Use @sevensunday.com
                    </button>
                  </div>
                  <input
                    type="email"
                    required
                    placeholder="user@sevensunday.com"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm text-[#172033] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                  />
                </div>

                {!bootstrap.hasUsers && (
                  <div className="p-3 rounded-lg bg-[#EAF4FF]/70 dark:bg-sky-950/30 border border-[#087CEB]/35 space-y-1">
                    <label className="flex items-center gap-1.5 text-xs font-bold text-[#172033] dark:text-sky-200">
                      <KeyRound className="w-3.5 h-3.5 text-[#087CEB]" />
                      <span>{t('auth.companyCode', 'Company Security Code')} (Optional)</span>
                    </label>
                    <input
                      type="text"
                      placeholder={t('auth.companyCodePlaceholder', 'Optional (min 4 chars) to lock other devices')}
                      value={regCompanyCode}
                      onChange={(e) => setRegCompanyCode(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono text-[#172033] dark:text-white bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                    />
                    <p className="text-[10px] text-slate-600 dark:text-slate-400">
                      Optional: leave blank for normal email & password access from any device, or enter 4+ characters to require device verification on future devices.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1">
                      Department
                    </label>
                    <select
                      value={regDepartment}
                      onChange={(e) => setRegDepartment(e.target.value)}
                      className="w-full px-3 py-2 text-xs text-[#172033] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                    >
                      {availableDepts.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1">
                      Job Title
                    </label>
                    <input
                      type="text"
                      placeholder="Staff / Officer"
                      value={regJobTitle}
                      onChange={(e) => setRegJobTitle(e.target.value)}
                      className="w-full px-3 py-2 text-xs text-[#172033] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1">
                    {t('auth.password', 'Password')} (min. 8 characters, letters & numbers) *
                  </label>
                  <PasswordInput
                    required
                    minLength={8}
                    placeholder="Create a strong password (e.g. Ethiopia2025!)"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    visible={showRegPassword}
                    onVisibilityChange={setShowRegPassword}
                    showStrength
                    previewLabel="Password Preview"
                    className="w-full px-3.5 py-2 text-sm text-[#172033] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1">
                    Confirm Password *
                  </label>
                  <PasswordInput
                    required
                    minLength={8}
                    placeholder="Re-enter your password"
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    visible={showRegConfirmPassword}
                    onVisibilityChange={setShowRegConfirmPassword}
                    previewLabel="Confirm Password Preview"
                    className="w-full px-3.5 py-2 text-sm text-[#172033] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#087CEB]"
                  />
                  {regConfirmPassword && regPassword !== regConfirmPassword && (
                    <p className="mt-1 text-[11px] font-medium text-rose-600">
                      Passwords do not match yet.
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loading || (Boolean(regConfirmPassword) && regPassword !== regConfirmPassword)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg transition-colors"
                >
                  <UserPlus className="w-4 h-4" />
                  {loading
                    ? t('common.loading', 'Creating Account...')
                    : !bootstrap.hasUsers
                    ? t('auth.createAdmin')
                    : 'Create Account'}
                </button>
              </form>
            )}
          </>
        )}

        {onOpenDownloadCenter && (
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 text-center">
            <button
              type="button"
              onClick={onOpenDownloadCenter}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-[#18243A] dark:text-sky-200 bg-[#F8FAFC] dark:bg-slate-800 hover:bg-[#EAF4FF] dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 hover:border-[#087CEB] rounded-lg transition-colors"
            >
              <Smartphone className="w-4 h-4 text-[#087CEB]" />
              <span>Download App (Android, iOS, Windows, Mac, Linux, PWA)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
