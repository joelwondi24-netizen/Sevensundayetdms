import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Database,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  Wrench,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { api } from '../api';
import {
  getFirebaseAuthorizedOriginStatus,
  getLastConnectionProbe,
  signInWithCorporateGooglePopup,
  subscribeFirebaseAuth,
  testConnection,
} from '../lib/firebase';
import {
  deleteCloudStorageFile,
  uploadFileToCloudStorage,
  type StorageFolderPath,
} from '../lib/firebaseStorage';
import {
  clearSyncedCloudOps,
  ensureSignedInFirebaseUserDocument,
  flushCloudSyncQueue,
  getCloudSyncHealthStats,
  listCloudDocuments,
  runFirebaseDiagnostics,
  syncServerSnapshotToFirebase,
  type CloudSyncHealthStats,
  type DiagnosticStepResult,
} from '../lib/firebaseSync';

const ORGANIZED_STORAGE_FOLDERS: Array<{ value: StorageFolderPath; label: string }> = [
  { value: '/employees/photos/', label: '/employees/photos/ (Employee Photographs)' },
  { value: '/employees/documents/', label: '/employees/documents/ (Employee Contracts & IDs)' },
  { value: '/company/logo/', label: '/company/logo/ (Company Logo & Stamps)' },
  { value: '/company/documents/', label: '/company/documents/ (Company Policies & Letters)' },
  { value: '/products/images/', label: '/products/images/ (Product Images)' },
  { value: '/inventory/images/', label: '/inventory/images/ (Inventory Item Photos)' },
  { value: '/customers/documents/', label: '/customers/documents/ (Customer Files)' },
  { value: '/suppliers/documents/', label: '/suppliers/documents/ (Supplier Files)' },
  { value: '/sales/documents/', label: '/sales/documents/ (Sales Invoices & Orders)' },
  { value: '/purchases/documents/', label: '/purchases/documents/ (Purchase Orders & GRN)' },
  { value: '/reports/', label: '/reports/ (Exported PDF/Excel Reports)' },
  { value: '/attachments/', label: '/attachments/ (General Attachments)' },
];

interface FirebaseHealthDashboardProps {
  activeTenantId?: number;
  currentUserRole?: string;
}

export const FirebaseHealthDashboard: React.FC<FirebaseHealthDashboardProps> = ({
  activeTenantId = 1,
  currentUserRole = 'Employee',
}) => {
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [online, setOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [probe, setProbe] = useState(() => getLastConnectionProbe());
  const [health, setHealth] = useState<CloudSyncHealthStats>({
    pendingCount: 0,
    failedWritesCount: 0,
    failedUploadsCount: 0,
    syncedCount: 0,
    lastSuccessSyncAt: null,
    lastBackupStatus: 'Not backed up yet',
    lastError: null,
  });

  const [diagSteps, setDiagSteps] = useState<DiagnosticStepResult[]>([]);
  const [runningDiag, setRunningDiag] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  // Cloud Storage upload state
  const [selectedFolder, setSelectedFolder] = useState<StorageFolderPath>('/company/documents/');
  const [relatedRecordId, setRelatedRecordId] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [cloudDocs, setCloudDocs] = useState<Array<Record<string, unknown>>>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const originInfo = getFirebaseAuthorizedOriginStatus();

  const refreshHealth = async () => {
    await testConnection(true);
    setProbe(getLastConnectionProbe());
    setHealth(await getCloudSyncHealthStats());
  };

  const loadCloudFiles = async () => {
    setLoadingDocs(true);
    try {
      const list = await listCloudDocuments(String(activeTenantId || 1), 40);
      setCloudDocs(list.filter((d) => d.status !== 'Archived'));
    } catch {
      setCloudDocs([]);
    } finally {
      setLoadingDocs(false);
    }
  };

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((user) => {
      setFbUser(user);
      if (user?.emailVerified) {
        void loadCloudFiles();
      } else {
        setCloudDocs([]);
      }
    });
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onSyncEvt = () => {
      void getCloudSyncHealthStats().then(setHealth);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('sevensunday-firebase-sync-updated', onSyncEvt);
    void refreshHealth();
    return () => {
      unsub();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('sevensunday-firebase-sync-updated', onSyncEvt);
    };
  }, [activeTenantId]);

  const handleConnectFirebaseGoogle = async () => {
    setError(null);
    setNotice(null);
    setAuthBusy(true);
    try {
      const res = await signInWithCorporateGooglePopup();
      await ensureSignedInFirebaseUserDocument({
        companyId: String(activeTenantId || 1),
        role: currentUserRole,
      });
      const flushed = await flushCloudSyncQueue();
      await refreshHealth();
      await loadCloudFiles();
      setNotice(
        `Connected Firebase Auth as ${res.email || 'Google User'}. Flushed ${flushed.synced} pending Cloud operations.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Firebase Google sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRunDiagnostics = async () => {
    setError(null);
    setNotice(null);
    setRunningDiag(true);
    try {
      const steps = await runFirebaseDiagnostics();
      setDiagSteps(steps);
      await refreshHealth();
      const allPassed = steps.every((s) => s.ok);
      if (allPassed) {
        setNotice('All Firebase Firestore & Cloud Storage diagnostic tests passed.');
      } else {
        setError('Some Firebase diagnostic checks reported warnings or need sign-in/Console setup. Review details below.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Diagnostic test run failed.');
    } finally {
      setRunningDiag(false);
    }
  };

  const handlePushAllToCloud = async () => {
    setError(null);
    setNotice(null);
    setSyncingCloud(true);
    try {
      const dump = await api.get<{ tables?: Record<string, Array<Record<string, unknown>>> }>('/api/backup/export');
      const tables = dump?.tables || {};
      const res = await syncServerSnapshotToFirebase(tables, String(activeTenantId || 1));
      await flushCloudSyncQueue();
      await refreshHealth();
      await loadCloudFiles();
      setNotice(
        `Cloud backup sync finished: ${res.syncedDocs} Firestore documents synced, ${res.uploadedImages} images uploaded to Cloud Storage${res.failedDocs > 0 ? `, ${res.failedDocs} queued` : ''}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cloud sync failed.');
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleFlushQueue = async () => {
    setError(null);
    setNotice(null);
    setSyncingCloud(true);
    try {
      const res = await flushCloudSyncQueue();
      await clearSyncedCloudOps();
      await refreshHealth();
      setNotice(`Synchronized ${res.synced} pending records (${res.failed} failed, ${res.remaining} remaining).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Queue flush failed.');
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setNotice(null);
    setUploadProgress(0);
    try {
      const uploaded = await uploadFileToCloudStorage({
        file,
        fileName: file.name,
        folder: selectedFolder,
        companyId: String(activeTenantId || 1),
        department: 'General',
        relatedEntity: selectedFolder.split('/').filter(Boolean)[0] || 'attachments',
        relatedRecordId: relatedRecordId.trim() || 'manual-upload',
        onProgress: (pct) => setUploadProgress(pct),
      });
      setUploadProgress(null);
      setNotice(`Uploaded "${uploaded.fileName}" (${(uploaded.fileSize / 1024).toFixed(1)} KB) permanently to ${uploaded.storagePath}`);
      await loadCloudFiles();
      await refreshHealth();
    } catch (err) {
      setUploadProgress(null);
      setError(err instanceof Error ? err.message : 'Cloud Storage upload failed.');
    }
  };

  const handleDeleteCloudDoc = async (item: Record<string, unknown>) => {
    setError(null);
    setNotice(null);
    try {
      await deleteCloudStorageFile(String(item.storagePath || ''), String(item.docId || item.id || ''));
      setNotice(`Removed "${String(item.fileName || 'file')}" from Cloud Storage.`);
      await loadCloudFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove Cloud Storage file.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EAF4FF] dark:bg-slate-800 flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5 text-[#087CEB]" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#172033] dark:text-white">
                Firebase Cloud Firestore &amp; Cloud Storage Health Dashboard
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Project: <span className="font-mono">{originInfo.projectId}</span> · Database:{' '}
                <span className="font-mono">{originInfo.firestoreDatabaseId}</span> · Bucket:{' '}
                <span className="font-mono">{originInfo.storageBucket}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!fbUser?.emailVerified ? (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleConnectFirebaseGoogle()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#18243A] hover:bg-[#087CEB] disabled:opacity-60 rounded-lg whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {authBusy ? 'Connecting...' : 'Sign In with Google (Firebase Auth)'}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Firebase Auth Verified: {fbUser.email}
              </span>
            )}
            <button
              type="button"
              disabled={runningDiag}
              onClick={() => void handleRunDiagnostics()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#18243A] bg-[#DBEAFE] hover:bg-[#BFDBFE] border border-[#087CEB]/30 rounded-lg whitespace-nowrap"
            >
              <Wrench className="w-3.5 h-3.5 text-[#087CEB]" />
              {runningDiag ? 'Testing Firebase...' : 'Run Full Diagnostic Suite'}
            </button>
            <button
              type="button"
              disabled={syncingCloud}
              onClick={() => void handlePushAllToCloud()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg whitespace-nowrap"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              {syncingCloud ? 'Syncing Cloud...' : 'Sync All Data & Images to Cloud'}
            </button>
          </div>
        </div>

        {notice && (
          <div className="px-4 py-2.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="px-4 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {/* 10 Health Telemetry Indicators */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between text-slate-500">
              <span>Firebase Connection</span>
              <Database className="w-4 h-4 text-[#087CEB]" />
            </div>
            <div className="font-bold text-[#172033] dark:text-white mt-1">
              {probe.offline ? 'Offline / Misconfigured' : probe.reachable ? 'Reachable' : 'Connecting...'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Checked: {new Date(probe.checkedAt).toLocaleTimeString()}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between text-slate-500">
              <span>Firestore Read/Write</span>
              <Activity className="w-4 h-4 text-[#087CEB]" />
            </div>
            <div className="font-bold text-[#172033] dark:text-white mt-1">
              {fbUser?.emailVerified ? 'Verified Access Ready' : 'Sign-In Required for Cloud Writes'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Synced: {health.syncedCount} ops
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between text-slate-500">
              <span>Storage &amp; Auth Status</span>
              <ShieldCheck className="w-4 h-4 text-[#087CEB]" />
            </div>
            <div className="font-bold text-[#172033] dark:text-white mt-1">
              {fbUser?.emailVerified ? 'Authenticated & Verified' : 'Unverified / Local Session Only'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Failed Uploads: {health.failedUploadsCount}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between text-slate-500">
              <span>Internet &amp; Cloud Queue</span>
              {online ? <Wifi className="w-4 h-4 text-emerald-600" /> : <WifiOff className="w-4 h-4 text-amber-600" />}
            </div>
            <div className="font-bold text-[#172033] dark:text-white mt-1 tabular-nums">
              {online ? 'Online' : 'Offline'} · {health.pendingCount} Pending
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Failed DB Ops: {health.failedWritesCount}{' '}
              {(health.pendingCount > 0 || health.failedWritesCount > 0) && (
                <button type="button" onClick={() => void handleFlushQueue()} className="text-[#087CEB] font-semibold hover:underline ml-1">
                  Retry Now
                </button>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between text-slate-500">
              <span>Last Sync &amp; Backup</span>
              <HardDrive className="w-4 h-4 text-[#087CEB]" />
            </div>
            <div className="font-bold text-[#172033] dark:text-white mt-1 truncate" title={health.lastBackupStatus}>
              {health.lastSuccessSyncAt ? new Date(health.lastSuccessSyncAt).toLocaleString() : 'No Cloud Sync Yet'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 truncate" title={health.lastBackupStatus}>
              {health.lastBackupStatus}
            </div>
          </div>
        </div>

        {/* Diagnostic Test Results */}
        {diagSteps.length > 0 && (
          <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-2">
            <div className="text-xs font-bold text-[#172033] dark:text-white">
              Diagnostic Verification Results
            </div>
            <div className="space-y-1.5">
              {diagSteps.map((s) => (
                <div
                  key={s.step}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                >
                  <div className="flex items-center gap-2 font-semibold text-[#172033] dark:text-white">
                    {s.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    )}
                    <span>{s.step}</span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                    {s.detail}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Firebase Cloud Storage Uploader & Organized File Manager */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <FolderOpen className="w-4 h-4 text-[#087CEB]" />
            <div>
              <h3 className="text-base font-bold text-[#172033] dark:text-white">
                Firebase Cloud Storage File &amp; Image Repository ({cloudDocs.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Upload JPG, PNG, WEBP, SVG, PDF, DOC, DOCX, XLS, XLSX, CSV, TXT, or ZIP directly into organized Cloud Storage folders with permanent Firestore metadata.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadCloudFiles()}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#18243A] dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-lg"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingDocs ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <a
              href={originInfo.consoleAuthSettingsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#18243A] bg-[#DBEAFE] hover:bg-[#BFDBFE] border border-[#087CEB]/30 rounded-lg"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#087CEB]" />
              Firebase Console
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-5">
            <select
              value={selectedFolder}
              onChange={(e) => setSelectedFolder(e.target.value as StorageFolderPath)}
              className="w-full px-3 py-2 text-xs font-medium bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {ORGANIZED_STORAGE_FOLDERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <input
              type="text"
              placeholder="Related Record ID (e.g. SS-EMP-001, PROD-12)"
              value={relatedRecordId}
              onChange={(e) => setRelatedRecordId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#F8FAFC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="md:col-span-3">
            <label className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-lg cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              {uploadProgress !== null ? `Uploading ${uploadProgress}%` : 'Upload File / Image'}
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.svg,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip"
                onChange={(e) => void handleFileUpload(e)}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {uploadProgress !== null && (
          <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
            <div
              className="bg-[#087CEB] h-2 transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        )}

        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/60 font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-2.5 px-4">File Name</th>
                <th className="py-2.5 px-4">Storage Path</th>
                <th className="py-2.5 px-4">Type &amp; Size</th>
                <th className="py-2.5 px-4">Related Record</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {cloudDocs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    {fbUser?.emailVerified
                      ? 'No Cloud Storage documents uploaded for this company yet.'
                      : 'Sign in with Google (Firebase Auth) above to view, upload, preview, download, and manage Cloud Storage files.'}
                  </td>
                </tr>
              ) : (
                cloudDocs.map((item) => {
                  const downloadUrl = String(item.downloadUrl || '');
                  const fileName = String(item.fileName || 'file');
                  const fileSize = Number(item.fileSize || 0);
                  return (
                    <tr key={String(item.docId || item.id)}>
                      <td className="py-2.5 px-4 font-semibold text-[#172033] dark:text-white flex items-center gap-2">
                        <FileText className="w-3.5 h-3.5 text-[#087CEB] shrink-0" />
                        <span>{fileName}</span>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">
                        {String(item.storagePath || '')}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                        {String(item.fileType || '')} · {(fileSize / 1024).toFixed(1)} KB
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">
                        {String(item.relatedEntity || '')} #{String(item.relatedRecordId || '')}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {downloadUrl && (
                            <a
                              href={downloadUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              download={fileName}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#18243A] bg-[#DBEAFE] hover:bg-[#BFDBFE] border border-[#087CEB]/30 rounded-lg"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Preview / Download
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteCloudDoc(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
