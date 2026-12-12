import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FolderLock,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import {
  SUPABASE_OAUTH_CALLBACK_URL,
  SUPABASE_STORAGE_BUCKET,
  SUPABASE_URL,
  getCurrentSupabaseUser,
  getSupabaseAuthSettings,
  signInWithEmail,
  signInWithGoogle,
  type SupabaseAuthProviderSettings,
} from '../lib/supabaseClient.js';
import {
  deleteFileFromSupabaseBucket,
  listUserFilesFromSupabase,
  uploadFileToSupabaseBucket,
  type SupabaseFileCategory,
  type SupabaseUploadedFile,
} from '../lib/supabaseStorage';
import {
  fetchSupabaseDashboardStats,
  getSupabaseSyncStatus,
  runSupabaseConnectionDiagnostic,
  type SupabaseDashboardStats,
  type SupabaseDiagnosticReport,
} from '../lib/supabaseData';
import { api } from '../api';

const STORAGE_CATEGORIES: Array<{ value: SupabaseFileCategory; label: string }> = [
  { value: 'avatars', label: 'Avatars & Profile Photos' },
  { value: 'covers', label: 'Cover Images & Banners' },
  { value: 'employees', label: 'Employee Staff Photos' },
  { value: 'company-logo', label: 'Company Logo & Stamps' },
  { value: 'documents', label: 'Official Documents & PDFs' },
  { value: 'attachments', label: 'General Attachments' },
  { value: 'chat', label: 'Chat Attachments' },
  { value: 'products', label: 'Product & Inventory Images' },
  { value: 'reports', label: 'Exported Reports' },
];

export const SupabaseWorkspaceCard: React.FC = () => {
  const [stats, setStats] = useState<SupabaseDashboardStats | null>(null);
  const [files, setFiles] = useState<SupabaseUploadedFile[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<SupabaseFileCategory>('attachments');
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [diagReport, setDiagReport] = useState<SupabaseDiagnosticReport | null>(null);
  const [authSettings, setAuthSettings] = useState<SupabaseAuthProviderSettings | null>(null);
  const [syncStatus, setSyncStatus] = useState(() => getSupabaseSyncStatus());
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [copiedSchemaSql, setCopiedSchemaSql] = useState(false);

  // Inline Supabase user login (for users who logged in via local password / offline mode)
  const [sbEmail, setSbEmail] = useState('');
  const [sbPassword, setSbPassword] = useState('');
  const [signingInSb, setSigningInSb] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [user, sbStats, sbAuthSettings] = await Promise.all([
        getCurrentSupabaseUser(),
        fetchSupabaseDashboardStats(),
        getSupabaseAuthSettings(),
      ]);
      setStats(sbStats);
      setAuthSettings(sbAuthSettings);
      setSyncStatus(getSupabaseSyncStatus());
      if (user) {
        const list = await listUserFilesFromSupabase();
        setFiles(list);
      } else {
        setFiles([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to query Supabase workspace');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    const onRefresh = () => {
      setSyncStatus(getSupabaseSyncStatus());
      void refreshAll();
    };
    window.addEventListener('sevensunday:data-mutated', onRefresh);
    window.addEventListener('sevensunday:supabase-status', onRefresh);
    return () => {
      window.removeEventListener('sevensunday:data-mutated', onRefresh);
      window.removeEventListener('sevensunday:supabase-status', onRefresh);
    };
  }, [refreshAll]);

  const handleRunDiagnostic = async () => {
    setTesting(true);
    setError(null);
    setNotice(null);
    try {
      const report = await runSupabaseConnectionDiagnostic();
      setDiagReport(report);
      if (report.ok) {
        setNotice(`Connected: Database & Storage (${report.bucketUsed}) verified.`);
      }
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Supabase diagnostic failed');
    } finally {
      setTesting(false);
    }
  };

  const handleInlineSupabaseSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSigningInSb(true);
    setError(null);
    setNotice(null);
    try {
      const { data, error: signErr } = await signInWithEmail(sbEmail, sbPassword);
      if (signErr) throw signErr;
      if (data?.user) {
        setNotice(`Connected Supabase account: ${data.user.email}`);
        setSbPassword('');
        await refreshAll();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Supabase sign-in failed');
    } finally {
      setSigningInSb(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const uploaded = await uploadFileToSupabaseBucket(file, selectedCategory, 'workspace_storage');
      setNotice(`Saved "${uploaded.fileName}" to ${uploaded.bucketName}/${uploaded.storagePath}`);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Supabase upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (path: string, bucketName?: string) => {
    setError(null);
    setNotice(null);
    try {
      await deleteFileFromSupabaseBucket(path, bucketName);
      setNotice(`Deleted ${path}`);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const activeBucketLabel = stats?.storage?.bucketName || SUPABASE_STORAGE_BUCKET;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center">
            <Database className="w-5 h-5 text-emerald-600" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#172033] dark:text-white">
              Supabase Database &amp; Storage Bucket ({activeBucketLabel})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Endpoint: <span className="font-mono">{SUPABASE_URL}</span> · Private folder isolation by user ID
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleRunDiagnostic()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg"
          >
            <Wrench className="w-3.5 h-3.5" />
            {testing ? 'Testing...' : 'Test DB & Storage'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void refreshAll()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#18243A] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#087CEB] rounded-lg"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#087CEB] ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Live Health Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
          <span className="font-semibold text-slate-600 dark:text-slate-300">Auth Session</span>
          <span className={`font-bold ${stats?.authenticated ? 'text-emerald-600' : 'text-amber-600'}`}>
            {stats?.authenticated ? `Connected (${stats.userEmail})` : 'Not Signed Into Supabase'}
          </span>
        </div>
        <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
          <span className="font-semibold text-slate-600 dark:text-slate-300">Database Schema</span>
          <span className={`font-bold ${stats?.schemaReady ? 'text-emerald-600' : 'text-rose-600'}`}>
            {stats?.schemaReady ? 'Tables Ready' : 'Tables Missing (Run SQL)'}
          </span>
        </div>
        <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
          <span className="font-semibold text-slate-600 dark:text-slate-300">Storage ({activeBucketLabel})</span>
          <span className={`font-bold ${stats?.storage?.connected ? 'text-emerald-600' : 'text-amber-600'}`}>
            {stats?.storage?.connected
              ? `Connected (${stats.storage.bucketName})`
              : stats?.authenticated
              ? 'Not Connected / Check Policy'
              : 'Sign In to Verify'}
          </span>
        </div>
      </div>

      {error && (
        <div className="px-3.5 py-2.5 text-xs font-medium text-rose-700 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-lg">
          {error}
        </div>
      )}
      {syncStatus.lastSyncError && (
        <div className="px-3.5 py-2.5 text-xs font-medium text-rose-700 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-lg flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Last Supabase DB sync issue: {syncStatus.lastSyncError}</span>
        </div>
      )}
      {notice && (
        <div className="px-3.5 py-2.5 text-xs font-medium text-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {diagReport && (
        <div
          className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
            diagReport.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
          }`}
        >
          <div className="font-bold">Live Connection Diagnostic Result</div>
          <ul className="list-disc pl-5 space-y-0.5">
            {diagReport.details.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {!stats?.schemaReady && stats?.schemaError && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200 space-y-2.5">
          <div className="font-bold">Database Setup Required in Supabase SQL Editor</div>
          <p>{stats.schemaError}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void api
                  .get<{ ok: boolean; projectRef: string; sql: string }>('/api/supabase/schema-sql')
                  .then((res) => navigator.clipboard?.writeText(res.sql))
                  .then(() => {
                    setCopiedSchemaSql(true);
                    setNotice('Full SQL schema copied. Paste and run it inside your Supabase SQL Editor, then click Test DB & Storage.');
                    setTimeout(() => setCopiedSchemaSql(false), 3000);
                  })
                  .catch((err) => {
                    setError(err instanceof Error ? err.message : 'Unable to copy SQL script');
                  });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#18243A] hover:bg-[#172033] rounded-lg"
            >
              <Copy className="w-3.5 h-3.5 text-[#087CEB]" />
              {copiedSchemaSql ? 'Copied Full SQL Script!' : 'Copy Create-Tables SQL Script'}
            </button>
            <a
              href={`https://supabase.com/dashboard/project/${SUPABASE_URL.match(/^https:\/\/([a-z0-9-]+)\.supabase\.co/i)?.[1] || 'yytrogtufgogzrxpwrxg'}/sql/new`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#087CEB] bg-white hover:bg-[#EAF4FF] border border-[#087CEB]/40 rounded-lg"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open Supabase SQL Editor
            </a>
          </div>
        </div>
      )}

      {stats?.authenticated && !stats.storage.connected && stats.storage.error && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1">
          <div className="font-bold">Storage Bucket Connection Issue</div>
          <p>{stats.storage.error}</p>
        </div>
      )}

      {authSettings && (
        <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-[#172033] dark:text-white">
              <ShieldCheck className={`w-4 h-4 ${authSettings.googleEnabled ? 'text-emerald-600' : 'text-amber-600'}`} />
              <span>
                Supabase Google OAuth:{' '}
                <span className={authSettings.googleEnabled ? 'text-emerald-600' : 'text-amber-600'}>
                  {authSettings.googleEnabled ? 'Enabled' : 'Disabled in Supabase Dashboard'}
                </span>
              </span>
            </div>
            {SUPABASE_OAUTH_CALLBACK_URL && (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(SUPABASE_OAUTH_CALLBACK_URL).then(() => {
                    setCopiedCallback(true);
                    setTimeout(() => setCopiedCallback(false), 2000);
                  });
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#087CEB] bg-[#EAF4FF] hover:bg-[#DBEAFE] rounded-md"
              >
                <Copy className="w-3 h-3" />
                {copiedCallback ? 'Copied Callback URL' : 'Copy Callback URL'}
              </button>
            )}
          </div>
          {!authSettings.googleEnabled && (
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
              Add your Google OAuth <strong>Client ID</strong> and <strong>Client Secret</strong> under{' '}
              <strong>Supabase Dashboard → Authentication → Sign In / Providers → Google</strong>, and add{' '}
              <span className="font-mono font-semibold">{SUPABASE_OAUTH_CALLBACK_URL}</span> as an Authorized
              Redirect URI in Google Cloud Console.
            </p>
          )}
        </div>
      )}

      {!stats?.authenticated ? (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-3">
          <div>
            <strong>Connect Your Supabase Account:</strong> You are currently signed in via local workspace mode.
            Sign in with your confirmed Supabase email &amp; password (or Google) below to activate private{' '}
            <span className="font-mono font-bold">{activeBucketLabel}</span> storage uploads and per-user PostgreSQL sync.
          </div>
          <form onSubmit={handleInlineSupabaseSignIn} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="email"
              required
              placeholder="user@sevensunday.com"
              value={sbEmail}
              onChange={(e) => setSbEmail(e.target.value)}
              className="px-3 py-2 text-xs bg-white dark:bg-slate-900 text-[#172033] dark:text-white border border-amber-300 dark:border-amber-700 rounded-lg"
            />
            <input
              type="password"
              required
              placeholder="Supabase password"
              value={sbPassword}
              onChange={(e) => setSbPassword(e.target.value)}
              className="px-3 py-2 text-xs bg-white dark:bg-slate-900 text-[#172033] dark:text-white border border-amber-300 dark:border-amber-700 rounded-lg"
            />
            <button
              type="submit"
              disabled={signingInSb}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg"
            >
              <LogIn className="w-3.5 h-3.5" />
              {signingInSb ? 'Connecting...' : 'Connect Supabase'}
            </button>
            {authSettings?.googleEnabled && (
              <button
                type="button"
                onClick={() => void signInWithGoogle(window.location.origin)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-[#172033] bg-white hover:bg-slate-100 border border-slate-300 rounded-lg"
              >
                Continue with Google
              </button>
            )}
          </form>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
            <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500">Employees</div>
              <div className="text-lg font-bold font-mono text-[#172033] dark:text-white">{stats.counts.employees}</div>
            </div>
            <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500">Attendance</div>
              <div className="text-lg font-bold font-mono text-[#172033] dark:text-white">{stats.counts.attendance}</div>
            </div>
            <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500">Materials</div>
              <div className="text-lg font-bold font-mono text-[#172033] dark:text-white">{stats.counts.materials}</div>
            </div>
            <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500">Sales Orders</div>
              <div className="text-lg font-bold font-mono text-[#172033] dark:text-white">{stats.counts.salesOrders}</div>
            </div>
            <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500">Documents</div>
              <div className="text-lg font-bold font-mono text-[#172033] dark:text-white">{stats.counts.companyDocuments}</div>
            </div>
            <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500">Private Files</div>
              <div className="text-lg font-bold font-mono text-[#087CEB]">{stats.counts.userFiles || files.length}</div>
            </div>
            <div className="p-3 rounded-lg bg-[#EAF4FF] dark:bg-sky-950/40 border border-[#087CEB]/30">
              <div className="text-[11px] text-[#087CEB] font-semibold">Total User Rows</div>
              <div className="text-lg font-bold font-mono text-[#172033] dark:text-white">{stats.counts.totalRecords}</div>
            </div>
          </div>

          {/* Upload into user folder */}
          <div className="flex flex-wrap items-center gap-3 p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
            <FolderLock className="w-4 h-4 text-[#087CEB] shrink-0" />
            <span className="text-xs font-mono text-slate-600 dark:text-slate-300 truncate max-w-xs">
              {stats.userId}/
            </span>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as SupabaseFileCategory)}
              className="px-3 py-1.5 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {STORAGE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-lg cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              {uploading ? 'Uploading...' : `Upload to ${activeBucketLabel}`}
              <input type="file" disabled={uploading} onChange={handleUpload} className="hidden" />
            </label>
          </div>

          {/* File list */}
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/60 font-semibold text-slate-600 dark:text-slate-300">
                  <th className="py-2 px-3">File Name</th>
                  <th className="py-2 px-3">Folder</th>
                  <th className="py-2 px-3">Size</th>
                  <th className="py-2 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {files.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-5 text-center text-slate-500">
                      No files stored under your folder yet in bucket {activeBucketLabel}.
                    </td>
                  </tr>
                ) : (
                  files.map((f) => (
                    <tr key={f.storagePath}>
                      <td className="py-2 px-3 font-semibold text-[#172033] dark:text-white">{f.fileName}</td>
                      <td className="py-2 px-3 font-mono text-slate-500">{f.folderCategory}</td>
                      <td className="py-2 px-3 font-mono text-slate-500">
                        {Math.max(1, Math.round(f.fileSize / 1024))} KB
                      </td>
                      <td className="py-2 px-3 text-right space-x-2">
                        {f.signedUrl && (
                          <a
                            href={f.signedUrl}
                            target="_blank"
                            rel="noreferrer"
                            download={f.fileName}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-[#087CEB] bg-[#EAF4FF] rounded"
                          >
                            <Download className="w-3 h-3" />
                            Open
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDelete(f.storagePath, f.bucketName)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
