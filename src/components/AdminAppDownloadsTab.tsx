import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Download,
  ExternalLink,
  Pencil,
  Plus,
  QrCode,
  Save,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, getAuthToken } from '../api';
import type {
  AppDownloadCatalogResponse,
  AppPackageType,
  AppPlatformId,
  AppPlatformRecord,
  AppReleaseRecord,
} from '../types';

const PLATFORM_PACKAGE_OPTIONS: Record<AppPlatformId, AppPackageType[]> = {
  android: ['apk', 'play_store'],
  ios: ['ipa', 'mobileconfig', 'app_store', 'testflight'],
  windows: ['exe', 'msix', 'ms_store'],
  macos: ['dmg', 'pkg'],
  linux: ['appimage', 'deb', 'rpm'],
  chromebook: ['pwa'],
  web: ['pwa', 'web'],
};

const BINARY_PACKAGE_TYPES = new Set<AppPackageType>([
  'apk',
  'ipa',
  'mobileconfig',
  'exe',
  'msix',
  'dmg',
  'pkg',
  'appimage',
  'deb',
  'rpm',
]);

function encodeMetaHeader(meta: Record<string, unknown>): string {
  const json = JSON.stringify(meta);
  return btoa(unescape(encodeURIComponent(json)));
}

export const AdminAppDownloadsTab: React.FC = () => {
  const [catalog, setCatalog] = useState<AppDownloadCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // Upload Binary Form
  const [uploadPlatform, setUploadPlatform] = useState<AppPlatformId>('android');
  const [uploadPackageType, setUploadPackageType] = useState<AppPackageType>('apk');
  const [uploadVersion, setUploadVersion] = useState('1.0.0');
  const [uploadChannel, setUploadChannel] = useState<'Stable' | 'Beta'>('Stable');
  const [uploadReleaseDate, setUploadReleaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [uploadMinOs, setUploadMinOs] = useState('Android 8.0+');
  const [uploadArch, setUploadArch] = useState('Universal');
  const [uploadPermissions, setUploadPermissions] = useState('Camera, Storage, Biometrics, Notifications, Network');
  const [uploadChangelog, setUploadChangelog] = useState('Initial verified release.');
  const [uploadSha256, setUploadSha256] = useState('');
  const [uploadIsLatest, setUploadIsLatest] = useState(true);
  const [uploadIsRecommended, setUploadIsRecommended] = useState(true);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Store / TestFlight / PWA Link Form
  const [linkPlatform, setLinkPlatform] = useState<AppPlatformId>('ios');
  const [linkPackageType, setLinkPackageType] = useState<AppPackageType>('app_store');
  const [linkVersion, setLinkVersion] = useState('1.0.0');
  const [linkChannel, setLinkChannel] = useState<'Stable' | 'Beta'>('Stable');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkMinOs, setLinkMinOs] = useState('iOS 15.0+ / iPadOS 15.0+');
  const [savingLink, setSavingLink] = useState(false);

  // Announcement Form
  const [notifVersion, setNotifVersion] = useState('1.0.0');
  const [notifChannel, setNotifChannel] = useState<'Stable' | 'Beta'>('Stable');
  const [notifPlatform, setNotifPlatform] = useState<AppPlatformId | 'all'>('all');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMessage, setNotifMessage] = useState('');
  const [savingNotif, setSavingNotif] = useState(false);

  // Platform Editor Drafts
  const [platformDrafts, setPlatformDrafts] = useState<Record<string, AppPlatformRecord>>({});

  // Non-destructive Release Editor
  const [editingRelease, setEditingRelease] = useState<AppReleaseRecord | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<AppDownloadCatalogResponse>('/api/admin/app-releases');
      setCatalog(res);
      const drafts: Record<string, AppPlatformRecord> = {};
      for (const p of res.platforms || []) {
        drafts[p.platform] = { ...p };
      }
      setPlatformDrafts(drafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load app download management data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUploadBinary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      setError('Select an installer file (.apk, .ipa, .mobileconfig, .exe, .msix, .dmg, .pkg, .AppImage, .deb, or .rpm) first.');
      return;
    }
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const token = getAuthToken();
      const meta = {
        platform: uploadPlatform,
        package_type: uploadPackageType,
        version: uploadVersion.trim() || '1.0.0',
        channel: uploadChannel,
        release_date: uploadReleaseDate,
        min_os_version: uploadMinOs.trim(),
        architecture: uploadArch.trim() || 'Universal',
        changelog: uploadChangelog.trim(),
        permissions: uploadPermissions
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        file_name: uploadFile.name,
        sha256_checksum: uploadSha256.trim(),
        is_latest: uploadIsLatest,
        is_recommended: uploadIsRecommended,
        is_published: true,
        is_enabled: true,
      };
      const buf = await uploadFile.arrayBuffer();
      const res = await fetch('/api/admin/app-releases/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'x-release-meta': encodeMetaHeader(meta),
        },
        body: buf,
      });
      const rawText = await res.text();
      let json: (AppReleaseRecord & { error?: string }) | null = null;
      try {
        json = rawText ? (JSON.parse(rawText) as AppReleaseRecord & { error?: string }) : null;
      } catch {
        json = null;
      }
      if (!res.ok || !json) {
        throw new Error(json?.error || rawText.slice(0, 180) || `Installer upload failed (${res.status}).`);
      }
      setUploadFile(null);
      setUploadSha256('');
      setNotice(
        `Uploaded ${json.platform}/${json.package_type} v${json.version} (${json.file_size_label}, SHA-256: ${json.sha256_checksum.slice(0, 12)}...).`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload application binary.');
    } finally {
      setUploading(false);
    }
  };

  const handleAddStoreLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLink(true);
    setError(null);
    setNotice(null);
    try {
      const isTestFlight = linkPackageType === 'testflight';
      await api.post('/api/admin/app-releases', {
        platform: linkPlatform,
        package_type: linkPackageType,
        version: linkVersion.trim() || '1.0.0',
        channel: linkChannel,
        min_os_version: linkMinOs.trim(),
        store_url: isTestFlight ? '' : linkUrl.trim(),
        testflight_url: isTestFlight ? linkUrl.trim() : '',
        is_latest: true,
        is_recommended: true,
        is_published: true,
        is_enabled: true,
      });
      setLinkUrl('');
      setNotice(`Saved official ${linkPackageType} listing for ${linkPlatform}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save store / TestFlight listing.');
    } finally {
      setSavingLink(false);
    }
  };

  const handleToggleReleaseFlag = async (
    rel: AppReleaseRecord,
    field: 'is_latest' | 'is_recommended' | 'is_published' | 'is_enabled'
  ) => {
    setError(null);
    try {
      await api.put(`/api/admin/app-releases/${rel.id}`, {
        [field]: !rel[field],
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update release flag.');
    }
  };

  const handleSaveEditedRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRelease) return;
    setSavingEdit(true);
    setError(null);
    setNotice(null);
    try {
      await api.put(`/api/admin/app-releases/${editingRelease.id}`, {
        version: editingRelease.version,
        channel: editingRelease.channel,
        release_date: editingRelease.release_date,
        min_os_version: editingRelease.min_os_version,
        architecture: editingRelease.architecture,
        store_url: editingRelease.store_url,
        testflight_url: editingRelease.testflight_url,
        changelog: editingRelease.changelog,
        is_latest: Boolean(editingRelease.is_latest),
        is_recommended: Boolean(editingRelease.is_recommended),
        is_published: Boolean(editingRelease.is_published),
        is_enabled: Boolean(editingRelease.is_enabled),
      });
      setNotice(
        `Updated release ${editingRelease.platform}/${editingRelease.package_type} v${editingRelease.version} (existing uploaded binary & checksum preserved).`
      );
      setEditingRelease(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save release changes.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteRelease = async (rel: AppReleaseRecord) => {
    setError(null);
    setNotice(null);
    try {
      await api.del(`/api/admin/app-releases/${rel.id}`);
      setNotice(`Removed release ${rel.platform}/${rel.package_type} v${rel.version}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete release.');
    }
  };

  const handleSavePlatformConfig = async (platform: AppPlatformId) => {
    const draft = platformDrafts[platform];
    if (!draft) return;
    setError(null);
    setNotice(null);
    try {
      await api.put(`/api/admin/app-platforms/${platform}`, {
        min_os_version: draft.min_os_version,
        system_requirements: draft.system_requirements,
        is_enabled: Boolean(draft.is_enabled),
        recommended_method: draft.recommended_method,
      });
      setNotice(`Saved ${draft.display_name} platform configuration.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update platform configuration.');
    }
  };

  const handleCreateNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingNotif(true);
    setError(null);
    setNotice(null);
    try {
      await api.post('/api/admin/app-notifications', {
        version: notifVersion.trim() || '1.0.0',
        channel: notifChannel,
        platform: notifPlatform,
        title: notifTitle.trim(),
        message: notifMessage.trim(),
      });
      setNotifTitle('');
      setNotifMessage('');
      setNotice('Published update notification to Download Center.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish update notification.');
    } finally {
      setSavingNotif(false);
    }
  };

  const handleDeleteNotification = async (id: number) => {
    setError(null);
    try {
      await api.del(`/api/admin/app-notifications/${id}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete notification.');
    }
  };

  const copyChecksum = async (rel: AppReleaseRecord) => {
    if (!rel.sha256_checksum) return;
    try {
      await navigator.clipboard.writeText(rel.sha256_checksum);
      setCopiedId(rel.id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  const uploadPackageChoices = PLATFORM_PACKAGE_OPTIONS[uploadPlatform].filter((p) => BINARY_PACKAGE_TYPES.has(p));

  return (
    <div className="space-y-6">
      {notice && (
        <div className="px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg">
          {notice}
        </div>
      )}
      {error && (
        <div className="px-4 py-2.5 text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg">
          {error}
        </div>
      )}

      {/* Download Statistics + Official QR Code */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#172033] dark:text-white">
                App &amp; Download Distribution Statistics
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real-time counters for package downloads, PWA installations, and QR code scans across all platforms.
              </p>
            </div>
            <a
              href="/download"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#087CEB] bg-[#EAF4FF] dark:bg-slate-800 rounded-lg"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              View /download Page
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">Package Downloads</div>
              <div className="text-2xl font-extrabold text-[#172033] dark:text-white mt-1">
                {catalog?.totals?.total_downloads ?? 0}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">PWA Installs</div>
              <div className="text-2xl font-extrabold text-[#087CEB] mt-1">
                {catalog?.totals?.total_pwa_installs ?? 0}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">QR Code Scans</div>
              <div className="text-2xl font-extrabold text-emerald-600 mt-1">
                {catalog?.totals?.total_qr_scans ?? 0}
              </div>
            </div>
          </div>

          {catalog?.analytics_by_platform && catalog.analytics_by_platform.length > 0 && (
            <div className="overflow-x-auto pt-2">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase text-slate-400">
                    <th className="py-2 pr-4">Platform</th>
                    <th className="py-2 pr-4">Package</th>
                    <th className="py-2 pr-4">Downloads</th>
                    <th className="py-2 pr-4">PWA Installs</th>
                    <th className="py-2">QR Scans</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {catalog.analytics_by_platform.map((row, idx) => (
                    <tr key={`${row.platform}-${row.package_type}-${idx}`}>
                      <td className="py-2 pr-4 font-bold uppercase">{row.platform}</td>
                      <td className="py-2 pr-4 font-mono">{row.package_type}</td>
                      <td className="py-2 pr-4 font-mono">{row.downloads_count}</td>
                      <td className="py-2 pr-4 font-mono">{row.pwa_installs_count}</td>
                      <td className="py-2 font-mono">{row.qr_scans_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Official QR Export Card */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col items-center justify-between text-center space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#172033] dark:text-white">
            <QrCode className="w-4 h-4 text-[#087CEB]" />
            Official Download QR Code
          </div>
          <div className="p-2 bg-white rounded-xl border border-slate-200">
            <img
              src="/api/app-downloads/qr?format=svg"
              alt="Seven Sunday ETMS QR"
              className="w-36 h-36 object-contain"
            />
          </div>
          <div className="text-[11px] font-mono text-slate-500 break-all">
            {catalog?.official_download_url || '/download'}
          </div>
          <div className="w-full grid grid-cols-2 gap-2">
            <a
              href="/api/app-downloads/qr?format=png&download=1"
              className="inline-flex items-center justify-center gap-1 py-2 text-xs font-bold text-white bg-[#18243A] hover:bg-[#243656] rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              PNG
            </a>
            <a
              href="/api/app-downloads/qr?format=svg&download=1"
              className="inline-flex items-center justify-center gap-1 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              SVG
            </a>
          </div>
        </div>
      </div>

      {/* Upload Signed Native Installer + Store Link Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleUploadBinary}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <Upload className="w-4 h-4 text-[#087CEB]" />
            <div>
              <h3 className="text-sm font-bold text-[#172033] dark:text-white">
                Upload Signed Installer Binary (APK, IPA, MOBILECONFIG, EXE, MSIX, DMG, PKG, AppImage, DEB, RPM)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Server validates magic-byte file signatures, stores packages privately, computes verified SHA-256 checksums, and exposes a live iPhone App Profile (.mobileconfig).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Target Platform
              </label>
              <select
                value={uploadPlatform}
                onChange={(e) => {
                  const nextPlat = e.target.value as AppPlatformId;
                  setUploadPlatform(nextPlat);
                  const choices = PLATFORM_PACKAGE_OPTIONS[nextPlat].filter((p) => BINARY_PACKAGE_TYPES.has(p));
                  if (choices.length > 0) setUploadPackageType(choices[0]);
                  if (nextPlat === 'ios') setUploadMinOs('iOS 15.0+ / iPadOS 15.0+');
                  else if (nextPlat === 'android') setUploadMinOs('Android 8.0+');
                  else if (nextPlat === 'windows') setUploadMinOs('Windows 10 / 11 (64-bit)');
                  else if (nextPlat === 'macos') setUploadMinOs('macOS 12.0+');
                  else if (nextPlat === 'linux') setUploadMinOs('Ubuntu 20.04+ / Debian 11+');
                }}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="android">Android</option>
                <option value="ios">iPhone &amp; iPad (.ipa / .mobileconfig)</option>
                <option value="windows">Windows 10 / 11</option>
                <option value="macos">macOS (MacBook / iMac)</option>
                <option value="linux">Linux Desktop</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Package Format
              </label>
              <select
                value={uploadPackageType}
                onChange={(e) => setUploadPackageType(e.target.value as AppPackageType)}
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {uploadPackageChoices.map((pt) => (
                  <option key={pt} value={pt}>
                    {pt.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Channel
              </label>
              <select
                value={uploadChannel}
                onChange={(e) => setUploadChannel(e.target.value as 'Stable' | 'Beta')}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="Stable">Stable</option>
                <option value="Beta">Beta</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Version
              </label>
              <input
                type="text"
                required
                value={uploadVersion}
                onChange={(e) => setUploadVersion(e.target.value)}
                placeholder="1.0.0"
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Release Date
              </label>
              <input
                type="date"
                value={uploadReleaseDate}
                onChange={(e) => setUploadReleaseDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Architecture
              </label>
              <input
                type="text"
                value={uploadArch}
                onChange={(e) => setUploadArch(e.target.value)}
                placeholder="Universal / arm64 / x64"
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Minimum Supported OS
              </label>
              <input
                type="text"
                value={uploadMinOs}
                onChange={(e) => setUploadMinOs(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Expected SHA-256 (Optional Integrity Check)
              </label>
              <input
                type="text"
                value={uploadSha256}
                onChange={(e) => setUploadSha256(e.target.value)}
                placeholder="Leave blank to auto-generate on upload"
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                App Permissions (comma separated)
              </label>
              <input
                type="text"
                value={uploadPermissions}
                onChange={(e) => setUploadPermissions(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Installer Binary File *
              </label>
              <input
                type="file"
                accept=".apk,.ipa,.mobileconfig,.exe,.msix,.dmg,.pkg,.AppImage,.deb,.rpm"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 dark:text-slate-300"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Release Notes / Changelog
            </label>
            <textarea
              rows={2}
              value={uploadChangelog}
              onChange={(e) => setUploadChangelog(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={uploadIsLatest}
                  onChange={(e) => setUploadIsLatest(e.target.checked)}
                  className="accent-[#087CEB]"
                />
                Mark as Latest
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={uploadIsRecommended}
                  onChange={(e) => setUploadIsRecommended(e.target.checked)}
                  className="accent-[#087CEB]"
                />
                Recommended for OS
              </label>
            </div>
            <button
              type="submit"
              disabled={uploading}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] disabled:opacity-60 rounded-lg"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploading ? 'Uploading & Hashing...' : 'Upload & Publish Installer'}
            </button>
          </div>
        </form>

        {/* Official Store / TestFlight / Notification Forms */}
        <div className="lg:col-span-5 space-y-5">
          <form
            onSubmit={handleAddStoreLink}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <ExternalLink className="w-4 h-4 text-[#087CEB]" />
              <h3 className="text-sm font-bold text-[#172033] dark:text-white">
                Add Official Store / TestFlight Link
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Platform
                </label>
                <select
                  value={linkPlatform}
                  onChange={(e) => {
                    const nextPlat = e.target.value as AppPlatformId;
                    setLinkPlatform(nextPlat);
                    const nonBinary = PLATFORM_PACKAGE_OPTIONS[nextPlat].filter((p) => !BINARY_PACKAGE_TYPES.has(p));
                    if (nonBinary.length > 0) setLinkPackageType(nonBinary[0]);
                  }}
                  className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="ios">iPhone &amp; iPad</option>
                  <option value="android">Android</option>
                  <option value="windows">Windows</option>
                  <option value="chromebook">Chromebook</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Listing Type
                </label>
                <select
                  value={linkPackageType}
                  onChange={(e) => setLinkPackageType(e.target.value as AppPackageType)}
                  className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {PLATFORM_PACKAGE_OPTIONS[linkPlatform]
                    .filter((p) => !BINARY_PACKAGE_TYPES.has(p))
                    .map((pt) => (
                      <option key={pt} value={pt}>
                        {pt}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={linkVersion}
                onChange={(e) => setLinkVersion(e.target.value)}
                placeholder="Version (1.0.0)"
                className="px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <select
                value={linkChannel}
                onChange={(e) => setLinkChannel(e.target.value as 'Stable' | 'Beta')}
                className="px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="Stable">Stable</option>
                <option value="Beta">Beta</option>
              </select>
            </div>

            <input
              type="url"
              required
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://apps.apple.com/... or https://play.google.com/..."
              className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <input
              type="text"
              value={linkMinOs}
              onChange={(e) => setLinkMinOs(e.target.value)}
              placeholder="Supported OS version"
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              disabled={savingLink}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-bold text-white bg-[#18243A] hover:bg-[#243656] rounded-lg"
            >
              <Plus className="w-3.5 h-3.5 text-[#38BDF8]" />
              {savingLink ? 'Saving Listing...' : 'Publish Store / TestFlight Link'}
            </button>
          </form>

          {/* Release Update Notification Form */}
          <form
            onSubmit={handleCreateNotification}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <Bell className="w-4 h-4 text-[#087CEB]" />
              <h3 className="text-sm font-bold text-[#172033] dark:text-white">
                Send Update Notification Banner
              </h3>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                value={notifVersion}
                onChange={(e) => setNotifVersion(e.target.value)}
                placeholder="1.0.1"
                className="px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <select
                value={notifChannel}
                onChange={(e) => setNotifChannel(e.target.value as 'Stable' | 'Beta')}
                className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="Stable">Stable</option>
                <option value="Beta">Beta</option>
              </select>
              <select
                value={notifPlatform}
                onChange={(e) => setNotifPlatform(e.target.value as AppPlatformId | 'all')}
                className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="all">All Platforms</option>
                <option value="android">Android</option>
                <option value="ios">iPhone / iPad</option>
                <option value="windows">Windows</option>
                <option value="macos">macOS</option>
                <option value="linux">Linux</option>
              </select>
            </div>
            <input
              type="text"
              required
              value={notifTitle}
              onChange={(e) => setNotifTitle(e.target.value)}
              placeholder="Announcement title (e.g. Android v1.0.1 Security Update)"
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <textarea
              rows={2}
              required
              value={notifMessage}
              onChange={(e) => setNotifMessage(e.target.value)}
              placeholder="Release highlights or upgrade guidance..."
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              disabled={savingNotif}
              className="w-full py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-lg"
            >
              {savingNotif ? 'Publishing...' : 'Publish Announcement'}
            </button>
          </form>
        </div>
      </div>

      {/* Published Releases & Installers Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#172033] dark:text-white flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#087CEB]" />
          Manage Published Releases &amp; Packages ({catalog?.releases?.length || 0})
        </h3>
        {loading && !catalog ? (
          <div className="text-xs text-slate-500">Loading releases...</div>
        ) : !catalog?.releases?.length ? (
          <div className="text-xs text-slate-500 p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/50 border border-dashed border-slate-200 dark:border-slate-700">
            No packages or external store links uploaded yet. Upload your first APK, EXE, DMG, or Linux package above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase text-slate-400">
                  <th className="py-2 pr-3">Platform / Type</th>
                  <th className="py-2 pr-3">Version</th>
                  <th className="py-2 pr-3">Size / Source</th>
                  <th className="py-2 pr-3">SHA-256</th>
                  <th className="py-2 pr-3">Downloads</th>
                  <th className="py-2 pr-3">Flags</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {catalog.releases.map((rel) => (
                  <tr key={rel.id}>
                    <td className="py-2.5 pr-3">
                      <span className="font-bold uppercase">{rel.platform}</span>{' '}
                      <span className="font-mono text-slate-500">/ {rel.package_type}</span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-bold">
                      v{rel.version} ({rel.channel})
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                      {rel.file_size_label || rel.store_url || rel.testflight_url || '—'}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[10px]">
                      {rel.sha256_checksum ? (
                        <button
                          type="button"
                          onClick={() => void copyChecksum(rel)}
                          className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 hover:underline"
                        >
                          {copiedId === rel.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {rel.sha256_checksum.slice(0, 12)}…
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-bold">{rel.download_count}</td>
                    <td className="py-2.5 pr-3">
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => void handleToggleReleaseFlag(rel, 'is_published')}
                          className={`px-2 py-0.5 text-[10px] font-bold rounded ${
                            rel.is_published
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {rel.is_published ? 'Published' : 'Draft'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleReleaseFlag(rel, 'is_latest')}
                          className={`px-2 py-0.5 text-[10px] font-bold rounded ${
                            rel.is_latest ? 'bg-[#EAF4FF] text-[#087CEB]' : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          Latest
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleReleaseFlag(rel, 'is_recommended')}
                          className={`px-2 py-0.5 text-[10px] font-bold rounded ${
                            rel.is_recommended ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          Recommended
                        </button>
                      </div>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEditingRelease({ ...rel })}
                          className="p-1.5 text-[#172033] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                          title="Edit release metadata (preserves uploaded file)"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteRelease(rel)}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                          title="Delete release"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Non-Destructive Edit Release Modal */}
      {editingRelease && (
        <div
          className="fixed inset-0 z-50 bg-[#18243A]/70 flex items-center justify-center p-4"
          onClick={() => setEditingRelease(null)}
        >
          <form
            onSubmit={handleSaveEditedRelease}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-[#172033] dark:text-white">
                  Edit Release · {editingRelease.platform.toUpperCase()} / {editingRelease.package_type}
                </h3>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                  Uploaded package binary{editingRelease.file_size_label ? ` (${editingRelease.file_size_label})` : ''} &amp; SHA-256 checksum remain preserved on disk.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRelease(null)}
                className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Version
                </label>
                <input
                  type="text"
                  required
                  value={editingRelease.version}
                  onChange={(e) => setEditingRelease({ ...editingRelease, version: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Channel
                </label>
                <select
                  value={editingRelease.channel}
                  onChange={(e) =>
                    setEditingRelease({ ...editingRelease, channel: e.target.value as 'Stable' | 'Beta' })
                  }
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="Stable">Stable</option>
                  <option value="Beta">Beta</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Release Date
                </label>
                <input
                  type="date"
                  value={editingRelease.release_date || ''}
                  onChange={(e) => setEditingRelease({ ...editingRelease, release_date: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Minimum Supported OS
                </label>
                <input
                  type="text"
                  value={editingRelease.min_os_version || ''}
                  onChange={(e) => setEditingRelease({ ...editingRelease, min_os_version: e.target.value })}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Architecture
                </label>
                <input
                  type="text"
                  value={editingRelease.architecture || ''}
                  onChange={(e) => setEditingRelease({ ...editingRelease, architecture: e.target.value })}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            {!editingRelease.file_size_bytes && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {editingRelease.package_type === 'testflight' ? 'TestFlight URL' : 'Store / External URL'}
                </label>
                <input
                  type="url"
                  value={
                    editingRelease.package_type === 'testflight'
                      ? editingRelease.testflight_url || ''
                      : editingRelease.store_url || ''
                  }
                  onChange={(e) =>
                    setEditingRelease(
                      editingRelease.package_type === 'testflight'
                        ? { ...editingRelease, testflight_url: e.target.value }
                        : { ...editingRelease, store_url: e.target.value }
                    )
                  }
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Release Notes / Changelog
              </label>
              <textarea
                rows={3}
                value={editingRelease.changelog || ''}
                onChange={(e) => setEditingRelease({ ...editingRelease, changelog: e.target.value })}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingRelease(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-lg"
              >
                <Save className="w-3.5 h-3.5" />
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Platform Availability & Requirements Settings */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#172033] dark:text-white flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[#087CEB]" />
          Platform Visibility &amp; System Requirements
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(catalog?.platforms || []).map((p) => {
            const draft = platformDrafts[p.platform] || p;
            return (
              <div
                key={p.platform}
                className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#172033] dark:text-white">{draft.display_name}</div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.is_enabled)}
                      onChange={(e) =>
                        setPlatformDrafts((prev) => ({
                          ...prev,
                          [p.platform]: { ...draft, is_enabled: e.target.checked },
                        }))
                      }
                      className="accent-[#087CEB]"
                    />
                    Enabled on /download
                  </label>
                </div>
                <input
                  type="text"
                  value={draft.min_os_version}
                  onChange={(e) =>
                    setPlatformDrafts((prev) => ({
                      ...prev,
                      [p.platform]: { ...draft, min_os_version: e.target.value },
                    }))
                  }
                  placeholder="Minimum OS version"
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <input
                  type="text"
                  value={draft.system_requirements}
                  onChange={(e) =>
                    setPlatformDrafts((prev) => ({
                      ...prev,
                      [p.platform]: { ...draft, system_requirements: e.target.value },
                    }))
                  }
                  placeholder="System requirements"
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleSavePlatformConfig(p.platform)}
                    className="px-3 py-1.5 text-[11px] font-bold text-white bg-[#18243A] hover:bg-[#243656] rounded-lg"
                  >
                    Save Platform
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Active Notifications List */}
      {catalog?.notifications && catalog.notifications.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#172033] dark:text-white">
            Active Update Announcements ({catalog.notifications.length})
          </h3>
          <div className="space-y-2">
            {catalog.notifications.map((n) => (
              <div
                key={n.id}
                className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs"
              >
                <div>
                  <div className="font-bold text-[#172033] dark:text-white">
                    {n.title} · <span className="font-mono text-[#087CEB]">v{n.version}</span> ({n.platform})
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">{n.message}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteNotification(n.id)}
                  className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg shrink-0"
                  title="Remove announcement"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
