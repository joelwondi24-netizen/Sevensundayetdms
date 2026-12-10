import JSZip from 'jszip';
import { api, getApiActorHeaders, getAuthToken } from '../api';

export interface LocalPackSummary {
  total_tables_with_rows: number;
  total_records: number;
  total_images: number;
  total_documents_and_files: number;
  total_pack_files: number;
  total_bytes: number;
}

export interface PackedPlatformFile {
  path: string;
  encoding: 'utf8' | 'base64';
  content: string;
  mime_type: string;
  size_bytes: number;
  category: 'database' | 'table' | 'image' | 'file' | 'docs';
}

export interface LocalFolderPackResponse {
  folder_name: string;
  generated_at: string;
  summary: LocalPackSummary;
  files: PackedPlatformFile[];
}

export interface LocalPcSyncConfig {
  folderName: string | null;
  preferredDrive: 'C' | 'D' | 'Custom';
  autoSyncEnabled: boolean;
  lastSavedAt: string | null;
  lastFileCount: number;
  lastTotalBytes: number;
  lastSummary: LocalPackSummary | null;
  lastError: string | null;
  hasStoredHandle?: boolean;
}

const CONFIG_STORAGE_KEY = 'seven_sunday_local_pc_sync_config';
const HANDLE_DB_NAME = 'seven-sunday-local-disk';
const HANDLE_STORE = 'directory_handles';
const HANDLE_KEY = 'primary_local_folder';
const TARGET_SUBFOLDER = 'SevenSunday-Platform-Data';

type FsDirectoryHandleLike = FileSystemDirectoryHandle & {
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
};

type WindowWithPickers = Window & {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<FsDirectoryHandleLike>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandle>;
};

export function isFileSystemDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as WindowWithPickers).showDirectoryPicker === 'function';
}

export function isRunningInsideIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function getLocalPcSyncConfig(): LocalPcSyncConfig {
  const defaults: LocalPcSyncConfig = {
    folderName: null,
    preferredDrive: 'D',
    autoSyncEnabled: true,
    lastSavedAt: null,
    lastFileCount: 0,
    lastTotalBytes: 0,
    lastSummary: null,
    lastError: null,
  };
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...(JSON.parse(raw) as Partial<LocalPcSyncConfig>) };
  } catch {
    return defaults;
  }
}

function saveLocalPcSyncConfig(patch: Partial<LocalPcSyncConfig>): LocalPcSyncConfig {
  const next: LocalPcSyncConfig = { ...getLocalPcSyncConfig(), ...patch };
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent('sevensunday-local-pc-sync-updated', { detail: next }));
  return next;
}

export function setLocalPcPreferredDrive(drive: 'C' | 'D' | 'Custom'): LocalPcSyncConfig {
  return saveLocalPcSyncConfig({ preferredDrive: drive });
}

export function setLocalPcAutoSyncEnabled(enabled: boolean): LocalPcSyncConfig {
  return saveLocalPcSyncConfig({ autoSyncEnabled: enabled });
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE)) {
        db.createObjectStore(HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open local folder handle store.'));
  });
}

async function storeDirectoryHandle(handle: FsDirectoryHandleLike): Promise<void> {
  const db = await openHandleDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(HANDLE_STORE, 'readwrite');
    tx.objectStore(HANDLE_STORE).put(handle, HANDLE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getStoredDirectoryHandle(): Promise<FsDirectoryHandleLike | null> {
  try {
    const db = await openHandleDb();
    return await new Promise<FsDirectoryHandleLike | null>((resolve) => {
      const tx = db.transaction(HANDLE_STORE, 'readonly');
      const req = tx.objectStore(HANDLE_STORE).get(HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as FsDirectoryHandleLike | undefined) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function disconnectLocalPcFolder(): Promise<void> {
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).delete(HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
  saveLocalPcSyncConfig({
    folderName: null,
    lastError: null,
  });
}

async function verifyHandlePermission(handle: FsDirectoryHandleLike, askUser: boolean): Promise<boolean> {
  try {
    if (typeof handle.queryPermission === 'function') {
      const current = await handle.queryPermission({ mode: 'readwrite' });
      if (current === 'granted') return true;
    }
    if (askUser && typeof handle.requestPermission === 'function') {
      const requested = await handle.requestPermission({ mode: 'readwrite' });
      return requested === 'granted';
    }
    return false;
  } catch {
    return false;
  }
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(base64);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function ensureSubdir(
  root: FileSystemDirectoryHandle,
  segments: string[]
): Promise<FileSystemDirectoryHandle> {
  let current = root;
  for (const seg of segments) {
    if (!seg) continue;
    current = await current.getDirectoryHandle(seg, { create: true });
  }
  return current;
}

async function writePackToDirectoryHandle(
  rootHandle: FsDirectoryHandleLike,
  pack: LocalFolderPackResponse
): Promise<LocalPcSyncConfig> {
  const appRoot = await rootHandle.getDirectoryHandle(TARGET_SUBFOLDER, { create: true });

  // Write every file in the platform bundle into its real subfolder on disk
  for (const file of pack.files) {
    const parts = file.path.split('/').filter(Boolean);
    const fileName = parts.pop();
    if (!fileName) continue;
    const dirHandle = await ensureSubdir(appRoot, parts);
    const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    try {
      if (file.encoding === 'base64') {
        await writable.write(base64ToUint8Array(file.content));
      } else {
        await writable.write(file.content);
      }
    } finally {
      await writable.close();
    }
  }

  return saveLocalPcSyncConfig({
    folderName: `${rootHandle.name}\\${TARGET_SUBFOLDER}`,
    lastSavedAt: new Date().toISOString(),
    lastFileCount: pack.summary.total_pack_files,
    lastTotalBytes: pack.summary.total_bytes,
    lastSummary: pack.summary,
    lastError: null,
  });
}

let inFlightSavePromise: Promise<LocalPcSyncConfig> | null = null;

export async function saveFullPlatformToHandle(handle: FsDirectoryHandleLike): Promise<LocalPcSyncConfig> {
  if (inFlightSavePromise) return inFlightSavePromise;
  inFlightSavePromise = (async () => {
    try {
      const pack = await api.get<LocalFolderPackResponse>('/api/backup/export-folder-pack');
      return await writePackToDirectoryHandle(handle, pack);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save platform files to local PC folder.';
      saveLocalPcSyncConfig({ lastError: msg });
      throw err;
    } finally {
      inFlightSavePromise = null;
    }
  })();
  return inFlightSavePromise;
}

export async function connectLocalPcFolder(): Promise<LocalPcSyncConfig> {
  const win = window as WindowWithPickers;
  if (typeof win.showDirectoryPicker !== 'function') {
    throw new Error(
      'Direct C:/D: folder access requires Chrome, Edge, or Desktop App (PWA). Use "Download Packed ZIP Folder to PC" below, which works in every browser.'
    );
  }
  let picked: FsDirectoryHandleLike;
  try {
    picked = await win.showDirectoryPicker({
      id: 'sevensunday-local-disk',
      mode: 'readwrite',
      startIn: 'documents',
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err || '');
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Folder selection was cancelled.');
    }
    if (
      (err instanceof DOMException && (err.name === 'SecurityError' || err.name === 'NotAllowedError')) ||
      /cross origin|sub frame|iframe|security/i.test(rawMsg)
    ) {
      throw new Error(
        'Browser preview iframe blocks direct C:/D: folder picking. Open the app in a new browser tab using the button below, or use "Save Packed ZIP Archive to C:/D:" right here.'
      );
    }
    throw err;
  }

  const granted = await verifyHandlePermission(picked, true);
  if (!granted) {
    throw new Error('Write permission to the selected PC folder was denied.');
  }
  await storeDirectoryHandle(picked);
  return await saveFullPlatformToHandle(picked);
}

export async function saveNowToConnectedPcFolder(): Promise<LocalPcSyncConfig> {
  const handle = await getStoredDirectoryHandle();
  if (!handle) {
    return await connectLocalPcFolder();
  }
  const granted = await verifyHandlePermission(handle, true);
  if (!granted) {
    throw new Error('Write permission was not granted for the linked folder. Please reconnect the folder.');
  }
  return await saveFullPlatformToHandle(handle);
}

export async function downloadPackedZipToPc(): Promise<{ filename: string; sizeBytes: number; viaPicker: boolean }> {
  const res = await fetch('/api/backup/export-archive', {
    method: 'GET',
    headers: {
      ...getApiActorHeaders(),
    },
  });
  if (!res.ok) {
    let msg = `Archive export failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const nameMatch = disposition.match(/filename="?([^"]+)"?/i);
  const filename = nameMatch ? nameMatch[1] : `SevenSunday-Local-Data-${new Date().toISOString().slice(0, 10)}.zip`;

  const win = window as WindowWithPickers;
  if (typeof win.showSaveFilePicker === 'function' && !isRunningInsideIframe()) {
    try {
      const fileHandle = await win.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: 'ZIP Packed Folder Archive (Save to Local Disk C: or D:)',
            accept: { 'application/zip': ['.zip'] },
          },
        ],
      });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      saveLocalPcSyncConfig({
        lastSavedAt: new Date().toISOString(),
        lastTotalBytes: blob.size,
        lastError: null,
      });
      return { filename, sizeBytes: blob.size, viaPicker: true };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('Save As dialog was cancelled.');
      }
      // Fall back cleanly to standard download if SaveFilePicker throws SecurityError
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);

  saveLocalPcSyncConfig({
    lastSavedAt: new Date().toISOString(),
    lastTotalBytes: blob.size,
    lastError: null,
  });
  return { filename, sizeBytes: blob.size, viaPicker: false };
}

export async function restorePlatformFromFile(
  file: File
): Promise<{ ok: boolean; restoredCounts: Record<string, number> }> {
  const lower = file.name.toLowerCase();
  let parsedPayload: Record<string, unknown>;

  if (lower.endsWith('.zip')) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const targetEntry = Object.values(zip.files).find(
      (entry) => !entry.dir && /(^|\/)full-database-backup\.json$/i.test(entry.name)
    );
    if (!targetEntry) {
      throw new Error('Could not find database/full-database-backup.json inside the selected ZIP archive.');
    }
    const jsonText = await targetEntry.async('text');
    parsedPayload = JSON.parse(jsonText) as Record<string, unknown>;
  } else {
    const text = await file.text();
    parsedPayload = JSON.parse(text) as Record<string, unknown>;
  }

  return await api.post<{ ok: boolean; restoredCounts: Record<string, number> }>('/api/backup/restore', parsedPayload);
}

let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;

export function scheduleLocalPcAutoSave(): void {
  if (typeof window === 'undefined') return;
  if (!getAuthToken()) return;
  const cfg = getLocalPcSyncConfig();
  if (!cfg.autoSyncEnabled || !cfg.folderName) return;

  if (autoSaveTimer) clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(async () => {
    autoSaveTimer = null;
    try {
      const handle = await getStoredDirectoryHandle();
      if (!handle) return;
      const granted = await verifyHandlePermission(handle, false);
      if (!granted) return;
      await saveFullPlatformToHandle(handle);
    } catch {
      // keep background auto-save silent on transient failures
    }
  }, 4500);
}

if (typeof window !== 'undefined') {
  window.addEventListener('sevensunday:data-mutated', () => {
    scheduleLocalPcAutoSave();
  });
}
