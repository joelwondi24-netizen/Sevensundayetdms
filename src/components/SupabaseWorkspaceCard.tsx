import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FolderLock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  SUPABASE_OAUTH_CALLBACK_URL,
  SUPABASE_STORAGE_BUCKET,
  SUPABASE_URL,
  getCurrentSupabaseUser,
  getSupabaseAuthSettings,
  type SupabaseAuthProviderSettings,
} from '../lib/supabaseClient.js';
import {
  deleteFileFromSupabaseBucket,
  listUserFilesFromSupabase,
  uploadFileToSupabaseBucket,
  type SupabaseFileCategory,
  type SupabaseUploadedFile,
} from '../lib/supabaseStorage';
import { fetchSupabaseDashboardStats, type SupabaseDashboardStats } from '../lib/supabaseData';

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
  const [authSettings, setAuthSettings] = useState<SupabaseAuthProviderSettings | null>(null);
  const [copiedCallback, setCopiedCallback] = useState(false);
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
  }, [refreshAll]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const uploaded = await uploadFileToSupabaseBucket(file, selectedCategory, 'workspace_storage');
      setNotice(`Saved "${uploaded.fileName}" to ${SUPABASE_STORAGE_BUCKET}/${uploaded.storagePath}`);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Supabase upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (path: string) => {
    setError(null);
    setNotice(null);
    try {
      await deleteFileFromSupabaseBucket(path);
      setNotice(`Deleted ${path}`);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center">
            <Database className="w-5 h-5 text-emerald-600" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#172033] dark:text-white">
              Supabase Database &amp; Storage Bucket ({SUPABASE_STORAGE_BUCKET})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Endpoint: <span className="font-mono">{SUPABASE_URL}</span> · Private folder isolation by user ID
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void refreshAll()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#18243A] dark:text-white bg-[#F8FAFC] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#087CEB] rounded-lg"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#087CEB] ${loading ? 'animate-spin' : ''}`} />
          Refresh Supabase Counts
        </button>
      </div>

      {error && (
        <div className="px-3.5 py-2.5 text-xs font-medium text-rose-700 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-lg">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-3.5 py-2.5 text-xs font-medium text-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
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
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
          Sign in with a confirmed Supabase Email/Password account or Continue with Google to unlock live per-user Supabase counts and personal folder uploads in <span className="font-mono font-bold">{SUPABASE_STORAGE_BUCKET}</span>.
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

          {!stats.schemaReady && stats.schemaError && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
              <strong>Schema Notice:</strong> {stats.schemaError}
            </div>
          )}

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
              {uploading ? 'Uploading...' : `Upload to ${SUPABASE_STORAGE_BUCKET}`}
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
                      No files stored under your folder yet in bucket {SUPABASE_STORAGE_BUCKET}.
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
                          onClick={() => void handleDelete(f.storagePath)}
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
