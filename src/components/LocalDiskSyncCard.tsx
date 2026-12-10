import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  ExternalLink,
  FileArchive,
  FolderOpen,
  FolderSync,
  HardDrive,
  Image as ImageIcon,
  RefreshCw,
  Trash2,
  Upload,
  AlertCircle,
} from 'lucide-react';
import {
  connectLocalPcFolder,
  disconnectLocalPcFolder,
  downloadPackedZipToPc,
  getLocalPcSyncConfig,
  getStoredDirectoryHandle,
  isFileSystemDirectoryPickerSupported,
  isRunningInsideIframe,
  restorePlatformFromFile,
  saveNowToConnectedPcFolder,
  setLocalPcAutoSyncEnabled,
  setLocalPcPreferredDrive,
  type LocalPcSyncConfig,
} from '../offline/localComputerSync';

interface LocalDiskSyncCardProps {
  onRestored?: () => void | Promise<void>;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export const LocalDiskSyncCard: React.FC<LocalDiskSyncCardProps> = ({ onRestored }) => {
  const [config, setConfig] = useState<LocalPcSyncConfig>(() => getLocalPcSyncConfig());
  const [hasHandle, setHasHandle] = useState(false);
  const [busyAction, setBusyAction] = useState<'folder' | 'zip' | 'restore' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const inIframe = isRunningInsideIframe();
  const fsSupported = isFileSystemDirectoryPickerSupported();

  useEffect(() => {
    let active = true;
    const refreshHandle = async () => {
      const handle = await getStoredDirectoryHandle();
      if (active) setHasHandle(Boolean(handle));
    };
    void refreshHandle();

    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<LocalPcSyncConfig>).detail;
      if (detail) setConfig(detail);
      else setConfig(getLocalPcSyncConfig());
      void refreshHandle();
    };
    window.addEventListener('sevensunday-local-pc-sync-updated', onUpdated);
    return () => {
      active = false;
      window.removeEventListener('sevensunday-local-pc-sync-updated', onUpdated);
    };
  }, []);

  const driveExample =
    config.preferredDrive === 'C'
      ? 'C:\\SevenSunday-Platform-Data\\'
      : config.preferredDrive === 'D'
      ? 'D:\\SevenSunday-Platform-Data\\'
      : 'Your Chosen PC Folder\\SevenSunday-Platform-Data\\';

  const handleConnectOrPickFolder = async () => {
    setError(null);
    setNotice(null);
    setBusyAction('folder');
    try {
      const updated = await connectLocalPcFolder();
      setConfig(updated);
      setHasHandle(true);
      setNotice(
        `Saved ${updated.lastFileCount} files (${formatBytes(updated.lastTotalBytes)}) permanently into PC folder "${updated.folderName}" (${updated.lastSummary?.total_records ?? 0} records, ${updated.lastSummary?.total_images ?? 0} images).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save to local computer folder.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveNowToLinkedFolder = async () => {
    setError(null);
    setNotice(null);
    setBusyAction('folder');
    try {
      const updated = await saveNowToConnectedPcFolder();
      setConfig(updated);
      setHasHandle(true);
      setNotice(
        `Updated all ${updated.lastFileCount} files (${formatBytes(updated.lastTotalBytes)}) inside "${updated.folderName}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update linked PC folder.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPackedZip = async () => {
    setError(null);
    setNotice(null);
    setBusyAction('zip');
    try {
      const res = await downloadPackedZipToPc();
      setNotice(
        res.viaPicker
          ? `Saved complete packed folder archive "${res.filename}" (${formatBytes(res.sizeBytes)}) to your chosen Local Disk location.`
          : `Downloaded complete packed folder archive "${res.filename}" (${formatBytes(res.sizeBytes)}). Move or extract it to ${driveExample} for permanent local storage.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build packed ZIP archive.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setNotice(null);
    setBusyAction('restore');
    try {
      const res = await restorePlatformFromFile(file);
      const totalRows = Object.values(res.restoredCounts || {}).reduce((acc, n) => acc + n, 0);
      setNotice(`Restored ${Object.keys(res.restoredCounts || {}).length} database tables (${totalRows} records) from "${file.name}".`);
      await onRestored?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore from local backup file.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnect = async () => {
    setError(null);
    setNotice(null);
    await disconnectLocalPcFolder();
    setHasHandle(false);
    setConfig(getLocalPcSyncConfig());
    setNotice('Unlinked the local PC folder handle.');
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#EAF4FF] dark:bg-slate-800 flex items-center justify-center shrink-0">
            <HardDrive className="w-5 h-5 text-[#087CEB]" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#172033] dark:text-white">
              Local Computer Permanent Save (Local Disk C: / D: Folder &amp; Complete File Pack)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Creates a real structured folder on your PC (<span className="font-mono">{driveExample}</span>) packing all entered records, names, staff photos, company logos/stamps, documents, CSV tables, JSON backup, and live SQLite database.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-[#F8FAFC] dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700">
          {(['C', 'D', 'Custom'] as const).map((drv) => (
            <button
              key={drv}
              type="button"
              onClick={() => setConfig(setLocalPcPreferredDrive(drv))}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                config.preferredDrive === drv
                  ? 'bg-[#18243A] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
              }`}
            >
              {drv === 'Custom' ? 'Custom Path' : `Local Disk (${drv}:)`}
            </button>
          ))}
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Direct PC Folder Live Sync */}
        <div className="lg:col-span-7 p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FolderSync className="w-4 h-4 text-[#087CEB]" />
              <span className="text-xs font-bold text-[#172033] dark:text-white">
                Direct PC Folder Writer (Live C:\ or D:\ Sync)
              </span>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={config.autoSyncEnabled}
                onChange={(e) => setConfig(setLocalPcAutoSyncEnabled(e.target.checked))}
                className="w-4 h-4 accent-[#087CEB]"
              />
              Auto-save on every data change
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500">Linked PC Folder</div>
              <div className="font-mono font-semibold text-[#172033] dark:text-white truncate mt-0.5" title={config.folderName || 'Not connected yet'}>
                {hasHandle && config.folderName ? config.folderName : 'Not linked yet'}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500">Last Saved Files</div>
              <div className="font-mono font-semibold text-[#172033] dark:text-white mt-0.5 tabular-nums">
                {config.lastFileCount > 0 ? `${config.lastFileCount} files (${formatBytes(config.lastTotalBytes)})` : 'Pending first save'}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500">Last PC Save Time</div>
              <div className="font-mono font-semibold text-[#172033] dark:text-white mt-0.5">
                {config.lastSavedAt ? new Date(config.lastSavedAt).toLocaleString() : 'Never'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {hasHandle ? (
              <>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleSaveNowToLinkedFolder()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'folder' ? 'animate-spin' : ''}`} />
                  {busyAction === 'folder' ? 'Writing Files to Disk...' : 'Save All Data & Images to Linked Folder'}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleConnectOrPickFolder()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#18243A] dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[#087CEB]" />
                  Change C:/D: Folder
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleDisconnect()}
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Unlink
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busyAction !== null || !fsSupported}
                onClick={() => void handleConnectOrPickFolder()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#18243A] hover:bg-[#172033] disabled:opacity-50 rounded-lg whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#087CEB]" />
                {busyAction === 'folder' ? 'Creating Folder & Packing Files...' : `Choose Local Disk (${config.preferredDrive}:) Folder & Save`}
              </button>
            )}

            {inIframe && typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#18243A] bg-[#DBEAFE] hover:bg-[#BFDBFE] border border-[#087CEB]/30 rounded-lg whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#087CEB]" />
                Open New Tab for Direct C:/D: Access
              </a>
            )}
          </div>

          {!fsSupported && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300">
              Your current browser does not allow direct folder writing. Use the Packed ZIP Archive button on the right to save all folders and files directly to Local Disk C: or D:.
            </p>
          )}
        </div>

        {/* Packed ZIP Archive & Restore */}
        <div className="lg:col-span-5 p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-3 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <FileArchive className="w-4 h-4 text-[#087CEB]" />
              <span className="text-xs font-bold text-[#172033] dark:text-white">
                Packed Folder Archive (.zip) &amp; Restore
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Packs every database table, Excel CSV, staff photo, company logo/stamp, document, and SQLite `.db` snapshot into one folder archive ready to save on Local Disk C: or D:.
            </p>
          </div>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleDownloadPackedZip()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg whitespace-nowrap"
            >
              <FileArchive className="w-4 h-4" />
              {busyAction === 'zip' ? 'Packing All Data & Images...' : `Save Packed Folder (.zip) to Local Disk (${config.preferredDrive}:)`}
            </button>

            <label className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#18243A] dark:text-sky-200 bg-[#DBEAFE] dark:bg-sky-950/60 hover:bg-[#BFDBFE] border border-[#087CEB]/30 rounded-lg cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5 text-[#087CEB]" />
              {busyAction === 'restore' ? 'Restoring Archive...' : 'Restore Full Platform from Local (.zip or .json)'}
              <input
                type="file"
                accept=".zip,.json"
                disabled={busyAction !== null}
                onChange={(e) => void handleRestoreFile(e)}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Folder Structure Breakdown */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
        <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 flex items-start gap-2">
          <Database className="w-4 h-4 text-[#087CEB] shrink-0 mt-0.5" />
          <div>
            <div className="font-mono font-bold text-[#172033] dark:text-white">database/</div>
            <div className="text-slate-500">full-database-backup.json &amp; sevensunday-live.db</div>
          </div>
        </div>
        <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 flex items-start gap-2">
          <HardDrive className="w-4 h-4 text-[#087CEB] shrink-0 mt-0.5" />
          <div>
            <div className="font-mono font-bold text-[#172033] dark:text-white">tables/*.csv</div>
            <div className="text-slate-500">Excel-ready sheets with all names &amp; entries</div>
          </div>
        </div>
        <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 flex items-start gap-2">
          <ImageIcon className="w-4 h-4 text-[#087CEB] shrink-0 mt-0.5" />
          <div>
            <div className="font-mono font-bold text-[#172033] dark:text-white">images/</div>
            <div className="text-slate-500">staff-photos/, company-branding/, form-attachments/</div>
          </div>
        </div>
        <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 flex items-start gap-2">
          <FolderOpen className="w-4 h-4 text-[#087CEB] shrink-0 mt-0.5" />
          <div>
            <div className="font-mono font-bold text-[#172033] dark:text-white">files/</div>
            <div className="text-slate-500">company-documents/, imported-files/, education-docs/</div>
          </div>
        </div>
      </div>
    </div>
  );
};
