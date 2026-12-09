import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Apple,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Chrome,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Globe,
  Info,
  Laptop,
  Monitor,
  QrCode,
  RefreshCw,
  Share,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tablet,
  Terminal,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type {
  AppDownloadCatalogResponse,
  AppInstallationGuide,
  AppPlatformId,
  AppPlatformRecord,
  AppReleaseRecord,
} from '../types';

interface DownloadCenterModuleProps {
  standalonePublic?: boolean;
  onOpenWeb?: () => void;
  companyName?: string;
}

const PACKAGE_LABELS: Record<string, string> = {
  apk: 'Android APK',
  play_store: 'Google Play Store',
  ipa: 'iPhone / iPad App (.ipa)',
  mobileconfig: 'iPhone / iPad App Profile (.mobileconfig)',
  app_store: 'App Store',
  testflight: 'TestFlight Beta',
  exe: 'Windows Installer (.exe)',
  msix: 'Windows MSIX Package',
  ms_store: 'Microsoft Store',
  dmg: 'macOS DMG',
  pkg: 'macOS PKG Installer',
  appimage: 'Linux AppImage',
  deb: 'Linux DEB Package',
  rpm: 'Linux RPM Package',
  pwa: 'Progressive Web App (PWA)',
  web: 'Web Browser',
};

const SUPPORTED_BROWSERS = [
  'Google Chrome',
  'Microsoft Edge',
  'Safari',
  'Firefox',
  'Opera',
  'Samsung Internet',
  'Brave',
];

function parseJsonStringArray(raw?: string): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

export const DownloadCenterModule: React.FC<DownloadCenterModuleProps> = ({
  standalonePublic = false,
  onOpenWeb,
  companyName = 'Seven Sunday Manufacturing & Trading PLC',
}) => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    deviceProfile,
    updateReady,
    install,
    applyUpdate,
  } = usePWAInstall();

  const [catalog, setCatalog] = useState<AppDownloadCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [expandedGuides, setExpandedGuides] = useState<Record<string, boolean>>({});
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);
  const [channelFilter, setChannelFilter] = useState<'All' | 'Stable' | 'Beta'>('All');

  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/app-downloads/catalog');
      if (!res.ok) throw new Error('Unable to load application download catalog.');
      const data = (await res.json()) as AppDownloadCatalogResponse;
      setCatalog(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load download catalog.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  // Record QR scan once when visitor arrives from /download?source=qr
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('source') === 'qr') {
        const key = 'ss_qr_scan_tracked';
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, '1');
          fetch('/api/app-downloads/track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              event_type: 'qr_scan',
              platform: deviceProfile.platform,
              package_type: 'web',
            }),
          }).catch(() => {});
        }
      }
    } catch {
      // ignore tracking error
    }
  }, [deviceProfile.platform]);

  const officialDownloadUrl = useMemo(() => {
    if (typeof window !== 'undefined') {
      return `${window.location.origin}/download`;
    }
    return catalog?.official_download_url || '/download';
  }, [catalog?.official_download_url]);

  const handleCopy = async (text: string, key: string, label?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (label) setActionMsg(`${label} copied to clipboard.`);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setActionMsg('Copy failed — please copy manually.');
    }
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Download Seven Sunday ETMS App',
          text: 'Install Seven Sunday ETMS on Android, iPhone, iPad, Windows, macOS, Linux, or Chromebook.',
          url: officialDownloadUrl,
        });
        return;
      } catch {
        // fallback to copy
      }
    }
    await handleCopy(officialDownloadUrl, 'share-url', 'Official download link');
  };

  const handleTrackStoreClick = (platform: AppPlatformId, packageType: string) => {
    fetch('/api/app-downloads/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_type: 'store_click',
        platform,
        package_type: packageType,
      }),
    }).catch(() => {});
  };

  const handleInstallPWA = async () => {
    if (isIOS) {
      setShowIOSModal(true);
      return;
    }
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        setActionMsg('Seven Sunday ETMS is installing on your device.');
      } else if (outcome === 'dismissed') {
        setActionMsg('Installation prompt dismissed. You can install anytime from your browser address bar or this page.');
      }
      return;
    }
    setActionMsg(
      `Your browser (${deviceProfile.browser}) may require opening the browser menu (Install App / Add to Home Screen / Apps) or using Chrome / Edge for one-click PWA install.`
    );
  };

  const platformMap = useMemo(() => {
    const map: Partial<Record<AppPlatformId, AppPlatformRecord>> = {};
    for (const p of catalog?.platforms || []) {
      map[p.platform] = p;
    }
    return map;
  }, [catalog?.platforms]);

  const guideMap = useMemo(() => {
    const map: Partial<Record<AppPlatformId, AppInstallationGuide>> = {};
    for (const g of catalog?.guides || []) {
      map[g.platform] = g;
    }
    return map;
  }, [catalog?.guides]);

  const releasesByPlatform = useMemo(() => {
    const map: Record<AppPlatformId, AppReleaseRecord[]> = {
      android: [],
      ios: [],
      windows: [],
      macos: [],
      linux: [],
      chromebook: [],
      web: [],
    };
    for (const r of catalog?.releases || []) {
      // Strictly never show APK for iOS
      if (r.platform === 'ios' && r.package_type === 'apk') continue;
      if (map[r.platform]) {
        map[r.platform].push(r);
      }
    }
    return map;
  }, [catalog?.releases]);

  const recommendedPlatform = deviceProfile.platform;

  const findRelease = (platform: AppPlatformId, packageType: string): AppReleaseRecord | undefined => {
    const list = releasesByPlatform[platform].filter((r) => r.package_type === packageType);
    if (list.length === 0) return undefined;
    return (
      list.find((r) => r.is_recommended) ||
      list.find((r) => r.is_latest && r.channel === 'Stable') ||
      list.find((r) => r.is_latest) ||
      list[0]
    );
  };

  const filteredHistoryReleases = useMemo(() => {
    const list = catalog?.releases || [];
    if (channelFilter === 'All') return list;
    return list.filter((r) => r.channel === channelFilter);
  }, [catalog?.releases, channelFilter]);

  const toggleGuide = (id: string) => {
    setExpandedGuides((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const buildIosOtaInstallUrl = (rel: AppReleaseRecord): string | null => {
    if (!rel.ota_manifest_url || typeof window === 'undefined') return null;
    const manifestAbs = `${window.location.origin}${rel.ota_manifest_url}`;
    return `itms-services://?action=download-manifest&url=${encodeURIComponent(manifestAbs)}`;
  };

  const renderPlatformMetadata = (
    release: AppReleaseRecord | undefined,
    fallbackPlatform?: AppPlatformRecord,
    defaultSizeLabel = 'Not uploaded yet'
  ) => {
    const version = release?.version || '1.0.0 (PWA Ready)';
    const releaseDate = release?.release_date || 'Live Profile';
    const sizeLabel = release?.file_size_label || (release?.store_url ? 'Store Hosted' : defaultSizeLabel);
    const minOs = release?.min_os_version || fallbackPlatform?.min_os_version || '—';
    const permissions = parseJsonStringArray(release?.permissions_json);

    return (
      <div className="space-y-2.5 text-xs">
        <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Version</div>
            <div className="font-mono font-bold text-[#172033] dark:text-white truncate">{version}</div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">File Size</div>
            <div className="font-semibold text-[#172033] dark:text-white truncate">{sizeLabel}</div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Release Date</div>
            <div className="font-mono text-slate-600 dark:text-slate-300 truncate">{releaseDate}</div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Supported OS</div>
            <div className="text-slate-600 dark:text-slate-300 truncate" title={minOs}>
              {minOs}
            </div>
          </div>
        </div>

        {release?.sha256_checksum && (
          <div className="p-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                <ShieldCheck className="w-3.5 h-3.5" />
                Verified SHA-256 Checksum
              </span>
              <button
                type="button"
                onClick={() => void handleCopy(release.sha256_checksum, `sha-${release.id}`, 'SHA-256 checksum')}
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
              >
                {copiedKey === `sha-${release.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copiedKey === `sha-${release.id}` ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="font-mono text-[10px] text-emerald-900 dark:text-emerald-200 break-all">
              {release.sha256_checksum}
            </div>
          </div>
        )}

        {permissions.length > 0 && (
          <div className="space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Application Permissions
            </div>
            <div className="flex flex-wrap gap-1">
              {permissions.map((perm) => (
                <span
                  key={perm}
                  className="px-2 py-0.5 text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded border border-slate-200 dark:border-slate-700"
                >
                  {perm}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderInstallGuideToggle = (platform: AppPlatformId) => {
    const guide = guideMap[platform];
    const steps = parseJsonStringArray(guide?.steps_json);
    if (!guide || steps.length === 0) return null;
    const isOpen = Boolean(expandedGuides[platform]);

    return (
      <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
        <button
          type="button"
          onClick={() => toggleGuide(platform)}
          className="w-full flex items-center justify-between text-xs font-semibold text-[#087CEB] hover:text-[#0265C4] py-1"
        >
          <span>{guide.title || 'Installation Instructions'}</span>
          {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
        {isOpen && (
          <div className="mt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-300 bg-[#F8FAFC] dark:bg-slate-800/60 p-3 rounded-lg border border-slate-200 dark:border-slate-700">
            <ol className="list-decimal list-inside space-y-1">
              {steps.map((step, i) => (
                <li key={i} className="leading-relaxed">
                  {step}
                </li>
              ))}
            </ol>
            {guide.notes && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200 dark:border-slate-700">
                {guide.notes}
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderPackageActionButton = (
    platform: AppPlatformId,
    packageType: string,
    label: string,
    primary = false
  ) => {
    const rel = findRelease(platform, packageType);
    const hasBinary = Boolean(rel?.download_url);
    const externalUrl = rel?.store_url || rel?.testflight_url || '';

    if (hasBinary && rel) {
      return (
        <a
          key={`${platform}-${packageType}`}
          href={`${rel.download_url}?os=${encodeURIComponent(deviceProfile.osLabel)}`}
          className={`w-full inline-flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold rounded-lg transition-colors ${
            primary
              ? 'bg-[#087CEB] hover:bg-[#0265C4] text-white'
              : 'bg-[#18243A] hover:bg-[#243656] text-white'
          }`}
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Download className="w-4 h-4 shrink-0" />
            <span className="truncate">{label}</span>
          </span>
          <span className="text-[10px] font-mono opacity-85 shrink-0">
            v{rel.version} · {rel.file_size_label || 'Download'}
          </span>
        </a>
      );
    }

    if (externalUrl) {
      return (
        <a
          key={`${platform}-${packageType}`}
          href={externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => handleTrackStoreClick(platform, packageType)}
          className={`w-full inline-flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold rounded-lg transition-colors ${
            primary
              ? 'bg-[#087CEB] hover:bg-[#0265C4] text-white'
              : 'bg-white dark:bg-slate-800 text-[#172033] dark:text-white border border-slate-300 dark:border-slate-700 hover:border-[#087CEB]'
          }`}
        >
          <span className="inline-flex items-center gap-2 truncate">
            <ExternalLink className="w-3.5 h-3.5 shrink-0 text-[#087CEB]" />
            <span className="truncate">{label}</span>
          </span>
          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
            v{rel?.version || '1.0.0'}
          </span>
        </a>
      );
    }

    return (
      <div
        key={`${platform}-${packageType}`}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/70 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg"
      >
        <span className="truncate">{label}</span>
        <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded shrink-0">
          Coming Soon
        </span>
      </div>
    );
  };

  // Recommended CTA based on detected device & uploaded releases
  const androidApkRelease = findRelease('android', 'apk');
  const windowsExeRelease = findRelease('windows', 'exe');
  const macDmgRelease = findRelease('macos', 'dmg');
  const linuxAppImageRelease = findRelease('linux', 'appimage') || findRelease('linux', 'deb');
  const iosIpaRelease = findRelease('ios', 'ipa');
  const iosProfileRelease = findRelease('ios', 'mobileconfig');
  const iosAppStoreRelease = findRelease('ios', 'app_store');
  const iosWebclipUrl = `/api/app-downloads/ios/webclip.mobileconfig?os=${encodeURIComponent(deviceProfile.osLabel)}`;

  const renderPrimaryRecommendedAction = () => {
    if (recommendedPlatform === 'android' && androidApkRelease?.download_url) {
      return (
        <a
          href={`${androidApkRelease.download_url}?os=${encodeURIComponent(deviceProfile.osLabel)}`}
          className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-xl shadow-sm transition-colors"
        >
          <Download className="w-4 h-4" />
          Download Android APK (v{androidApkRelease.version})
        </a>
      );
    }
    if (recommendedPlatform === 'ios') {
      const otaUrl = iosIpaRelease ? buildIosOtaInstallUrl(iosIpaRelease) : null;
      if (otaUrl && iosIpaRelease) {
        return (
          <a
            href={otaUrl}
            onClick={() => handleTrackStoreClick('ios', 'ipa')}
            className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-xl shadow-sm transition-colors"
          >
            <Download className="w-4 h-4" />
            Install iPhone App (.ipa · v{iosIpaRelease.version})
          </a>
        );
      }
      if (iosAppStoreRelease?.store_url) {
        return (
          <a
            href={iosAppStoreRelease.store_url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => handleTrackStoreClick('ios', 'app_store')}
            className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-xl shadow-sm transition-colors"
          >
            <ExternalLink className="w-4 h-4" />
            Download on the App Store
          </a>
        );
      }
      return (
        <a
          href={
            iosProfileRelease?.download_url
              ? `${iosProfileRelease.download_url}?os=${encodeURIComponent(deviceProfile.osLabel)}`
              : iosWebclipUrl
          }
          className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-xl shadow-sm transition-colors"
        >
          <Download className="w-4 h-4" />
          Download iPhone App (.mobileconfig)
        </a>
      );
    }
    if (recommendedPlatform === 'windows' && windowsExeRelease?.download_url) {
      return (
        <a
          href={`${windowsExeRelease.download_url}?os=${encodeURIComponent(deviceProfile.osLabel)}`}
          className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-xl shadow-sm transition-colors"
        >
          <Download className="w-4 h-4" />
          Download Windows Installer (v{windowsExeRelease.version})
        </a>
      );
    }
    if (recommendedPlatform === 'macos' && macDmgRelease?.download_url) {
      return (
        <a
          href={`${macDmgRelease.download_url}?os=${encodeURIComponent(deviceProfile.osLabel)}`}
          className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-xl shadow-sm transition-colors"
        >
          <Download className="w-4 h-4" />
          Download macOS DMG (v{macDmgRelease.version})
        </a>
      );
    }
    if (recommendedPlatform === 'linux' && linuxAppImageRelease?.download_url) {
      return (
        <a
          href={`${linuxAppImageRelease.download_url}?os=${encodeURIComponent(deviceProfile.osLabel)}`}
          className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-xl shadow-sm transition-colors"
        >
          <Download className="w-4 h-4" />
          Download for Linux (v{linuxAppImageRelease.version})
        </a>
      );
    }
    return (
      <button
        type="button"
        onClick={() => void handleInstallPWA()}
        className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-xl shadow-sm transition-colors"
      >
        <Download className="w-4 h-4" />
        {isInstalled ? 'Installed as App' : 'Install Seven Sunday ETMS (PWA)'}
      </button>
    );
  };

  const isPlatformEnabled = (id: AppPlatformId) => {
    const rec = platformMap[id];
    return rec ? Boolean(rec.is_enabled) : true;
  };

  return (
    <div className="space-y-6">
      {/* Hero Banner + Smart Device Detection */}
      <section className="relative overflow-hidden rounded-2xl bg-[#18243A] text-white border border-slate-700/80 shadow-lg">
        <div className="p-6 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <img
                src="/assets/aistudio/Seven_Sunday_app_icon_e967a609.png"
                alt="Seven Sunday ETMS Logo"
                className="w-14 h-14 rounded-2xl bg-white p-1.5 object-contain border border-white/20 shadow"
              />
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#38BDF8]">
                  <Sparkles className="w-3.5 h-3.5" />
                  Official Multi-Platform Application Center
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-0.5">
                  Download Seven Sunday ETMS App
                </h1>
              </div>
            </div>

            <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-2xl">
              Connect teams, manage operations, and enjoy Seven Sunday ETMS on all your devices — Android, iPhone,
              iPad, Windows, macOS, Linux, Chromebook, and modern browsers.
            </p>

            {/* Smart Device Detection Card */}
            <div className="p-4 rounded-xl bg-white/10 border border-white/15 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#7DD3FC]">
                  Detected Device: {deviceProfile.osLabel} · {deviceProfile.deviceBrandHint}
                </span>
                <span className="font-mono px-2 py-0.5 rounded bg-white/10 text-slate-200">
                  Browser: {deviceProfile.browser}
                </span>
              </div>
              <div className="text-sm font-bold text-white">{deviceProfile.recommendedHeadline}</div>
              <p className="text-xs text-slate-300 leading-relaxed">{deviceProfile.recommendedDetail}</p>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {renderPrimaryRecommendedAction()}

              {!isInstalled && (
                <button
                  type="button"
                  onClick={() => void handleInstallPWA()}
                  className="inline-flex items-center gap-2 px-4 py-3 text-xs font-bold text-[#18243A] bg-white hover:bg-[#EAF4FF] rounded-xl transition-colors"
                >
                  <Smartphone className="w-4 h-4 text-[#087CEB]" />
                  Install as PWA
                </button>
              )}

              {updateReady && (
                <button
                  type="button"
                  onClick={() => void applyUpdate()}
                  className="inline-flex items-center gap-2 px-4 py-3 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  Update Available — Reload
                </button>
              )}

              {onOpenWeb && (
                <button
                  type="button"
                  onClick={onOpenWeb}
                  className="inline-flex items-center gap-2 px-4 py-3 text-xs font-bold text-white bg-white/15 hover:bg-white/25 border border-white/20 rounded-xl transition-colors"
                >
                  <Globe className="w-4 h-4 text-[#38BDF8]" />
                  {standalonePublic ? 'Open Seven Sunday ETMS Web' : 'Return to Workspace'}
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleShare()}
                className="inline-flex items-center gap-1.5 px-3.5 py-3 text-xs font-semibold text-slate-200 bg-white/10 hover:bg-white/20 border border-white/15 rounded-xl transition-colors"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share Link
              </button>

              <button
                type="button"
                onClick={() => void handleCopy(officialDownloadUrl, 'official-url', 'Official download URL')}
                className="inline-flex items-center gap-1.5 px-3.5 py-3 text-xs font-semibold text-slate-200 bg-white/10 hover:bg-white/20 border border-white/15 rounded-xl transition-colors"
              >
                {copiedKey === 'official-url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                Copy Link
              </button>
            </div>
          </div>

          {/* Right Side QR Quick Install Card */}
          <div className="lg:col-span-5 flex flex-col items-center lg:items-end">
            <div className="w-full max-w-xs bg-white text-[#172033] rounded-2xl p-5 shadow-xl border border-slate-200 space-y-3 text-center">
              <div className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-wider text-[#18243A]">
                <QrCode className="w-4 h-4 text-[#087CEB]" />
                Scan on Phone or Tablet
              </div>
              <div className="bg-white p-2 rounded-xl border border-slate-200 inline-block">
                <img
                  src="/api/app-downloads/qr?format=svg"
                  alt="Seven Sunday ETMS Official Download QR Code"
                  className="w-40 h-40 object-contain"
                />
              </div>
              <p className="text-[11px] text-slate-600 leading-snug">
                Scan with your Android, Samsung, iPhone, or iPad camera to open <span className="font-mono font-semibold">/download</span> directly.
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <a
                  href="/api/app-downloads/qr?format=png&download=1"
                  className="px-2.5 py-1.5 text-[11px] font-bold text-[#18243A] bg-slate-100 hover:bg-[#EAF4FF] border border-slate-200 rounded-lg"
                >
                  Save QR (PNG)
                </a>
                <a
                  href="/api/app-downloads/qr?format=svg&download=1"
                  className="px-2.5 py-1.5 text-[11px] font-bold text-[#18243A] bg-slate-100 hover:bg-[#EAF4FF] border border-slate-200 rounded-lg"
                >
                  Save QR (SVG)
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {actionMsg && (
        <div className="px-4 py-3 text-xs font-medium text-sky-900 dark:text-sky-200 bg-[#EAF4FF] dark:bg-sky-950/60 border border-[#087CEB]/40 rounded-xl flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <Info className="w-4 h-4 text-[#087CEB] shrink-0" />
            {actionMsg}
          </span>
          <button type="button" onClick={() => setActionMsg(null)} className="text-slate-500 hover:text-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Active Update Announcements */}
      {catalog?.notifications && catalog.notifications.length > 0 && (
        <section className="space-y-2">
          {catalog.notifications.slice(0, 3).map((notif) => (
            <div
              key={notif.id}
              className="px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 text-[#087CEB] mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-[#172033] dark:text-white">
                    {notif.title}{' '}
                    <span className="ml-1.5 font-mono text-[10px] px-2 py-0.5 rounded bg-[#EAF4FF] dark:bg-slate-800 text-[#087CEB]">
                      v{notif.version} · {notif.channel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{notif.message}</p>
                </div>
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                {notif.created_at?.slice(0, 10)}
              </span>
            </div>
          ))}
        </section>
      )}

      {/* Supported Devices Overview Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {[
          { id: 'android', title: 'Android', sub: 'Samsung · Pixel · Huawei', icon: <Smartphone className="w-4 h-4 text-emerald-600" /> },
          { id: 'ios', title: 'iPhone & iPad', sub: 'iOS · iPadOS Safari', icon: <Tablet className="w-4 h-4 text-slate-700 dark:text-slate-200" /> },
          { id: 'windows', title: 'Windows', sub: 'Windows 10 & 11', icon: <Monitor className="w-4 h-4 text-[#087CEB]" /> },
          { id: 'macos', title: 'macOS', sub: 'Apple Silicon & Intel', icon: <Apple className="w-4 h-4 text-slate-800 dark:text-white" /> },
          { id: 'linux', title: 'Linux', sub: 'AppImage · DEB · RPM', icon: <Terminal className="w-4 h-4 text-amber-600" /> },
          { id: 'chromebook', title: 'Chromebook', sub: 'ChromeOS PWA', icon: <Laptop className="w-4 h-4 text-sky-600" /> },
          { id: 'web', title: 'Web Browsers', sub: 'Chrome · Edge · Safari+', icon: <Globe className="w-4 h-4 text-indigo-600" /> },
        ].map((item) => {
          const isRec = recommendedPlatform === item.id;
          return (
            <div
              key={item.id}
              className={`p-3 rounded-xl border text-left transition-colors ${
                isRec
                  ? 'bg-[#EAF4FF] dark:bg-sky-950/40 border-[#087CEB] shadow-sm'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-1 mb-1">
                {item.icon}
                {isRec && (
                  <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#087CEB] text-white">
                    Your Device
                  </span>
                )}
              </div>
              <div className="text-xs font-bold text-[#172033] dark:text-white truncate">{item.title}</div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{item.sub}</div>
            </div>
          );
        })}
      </section>

      {/* Platform Download Cards Grid */}
      {loading && !catalog ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500">
          Loading verified packages &amp; platform installers...
        </div>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {/* 1. ANDROID CARD */}
          {isPlatformEnabled('android') && (
            <article
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 flex flex-col justify-between gap-4 ${
                recommendedPlatform === 'android'
                  ? 'border-[#087CEB] ring-2 ring-[#087CEB]/20'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center">
                      <Smartphone className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-[#172033] dark:text-white">Android</h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Smartphones, Tablets, Samsung Galaxy, Pixel &amp; Huawei
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded">
                    <ShieldCheck className="w-3 h-3" />
                    Verified
                  </span>
                </div>

                {renderPlatformMetadata(
                  androidApkRelease || findRelease('android', 'play_store'),
                  platformMap.android
                )}

                <div className="space-y-2">
                  {renderPackageActionButton('android', 'apk', 'Download Android APK', true)}
                  {renderPackageActionButton('android', 'play_store', 'Get it on Google Play')}
                </div>
              </div>
              {renderInstallGuideToggle('android')}
            </article>
          )}

          {/* 2. iPHONE & iPAD CARD (NEVER OFFERS APK) */}
          {isPlatformEnabled('ios') && (
            <article
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 flex flex-col justify-between gap-4 ${
                recommendedPlatform === 'ios'
                  ? 'border-[#087CEB] ring-2 ring-[#087CEB]/20'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
                      <Apple className="w-6 h-6 text-[#172033] dark:text-white" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-[#172033] dark:text-white">iPhone &amp; iPad</h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Direct App Profile (.mobileconfig), IPA, App Store &amp; TestFlight
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold bg-sky-50 dark:bg-sky-950/50 text-[#087CEB] border border-sky-200 dark:border-sky-800 rounded">
                    iOS / iPadOS
                  </span>
                </div>

                {renderPlatformMetadata(
                  iosIpaRelease || iosProfileRelease || iosAppStoreRelease || findRelease('ios', 'testflight'),
                  platformMap.ios,
                  'iOS Profile Ready'
                )}

                <div className="space-y-2">
                  {iosIpaRelease?.download_url && (
                    <>
                      {buildIosOtaInstallUrl(iosIpaRelease) && (
                        <a
                          href={buildIosOtaInstallUrl(iosIpaRelease)!}
                          onClick={() => handleTrackStoreClick('ios', 'ipa')}
                          className="w-full inline-flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold rounded-lg transition-colors bg-[#087CEB] hover:bg-[#0265C4] text-white"
                        >
                          <span className="inline-flex items-center gap-2 truncate">
                            <Download className="w-4 h-4 shrink-0" />
                            <span className="truncate">Install iPhone App Over-the-Air (.ipa)</span>
                          </span>
                          <span className="text-[10px] font-mono opacity-85 shrink-0">
                            v{iosIpaRelease.version} · OTA
                          </span>
                        </a>
                      )}
                      {renderPackageActionButton(
                        'ios',
                        'ipa',
                        'Download Signed iPhone App (.ipa)',
                        !buildIosOtaInstallUrl(iosIpaRelease)
                      )}
                    </>
                  )}

                  {iosProfileRelease?.download_url ? (
                    renderPackageActionButton(
                      'ios',
                      'mobileconfig',
                      'Download iPhone App Profile (.mobileconfig)',
                      !iosIpaRelease?.download_url
                    )
                  ) : (
                    <a
                      href={iosWebclipUrl}
                      className={`w-full inline-flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold rounded-lg transition-colors ${
                        !iosIpaRelease?.download_url
                          ? 'bg-[#087CEB] hover:bg-[#0265C4] text-white'
                          : 'bg-[#18243A] hover:bg-[#243656] text-white'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 truncate">
                        <Download className="w-4 h-4 shrink-0" />
                        <span className="truncate">Download iPhone App (.mobileconfig)</span>
                      </span>
                      <span className="text-[10px] font-mono opacity-90 shrink-0">Direct Install</span>
                    </a>
                  )}

                  {renderPackageActionButton('ios', 'app_store', 'Download on the App Store')}
                  {renderPackageActionButton('ios', 'testflight', 'TestFlight Beta Installation')}
                  <button
                    type="button"
                    onClick={() => setShowIOSModal(true)}
                    className="w-full inline-flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-[#18243A] dark:text-white bg-[#EAF4FF] dark:bg-slate-800 hover:bg-[#DBEAFE] border border-[#087CEB]/40 rounded-lg transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Share className="w-3.5 h-3.5 text-[#087CEB]" />
                      Safari: Share → Add to Home Screen
                    </span>
                    <span className="text-[10px] font-bold text-[#087CEB]">PWA Ready</span>
                  </button>
                </div>

                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed space-y-1">
                  <p>
                    <strong>Direct iPhone Profile (.mobileconfig):</strong> Tap Download above in Safari, allow the
                    configuration profile, then open <strong>Settings → Profile Downloaded → Install</strong> to place
                    Seven Sunday ETMS on your Home Screen.
                  </p>
                  <p>
                    <strong>Safari PWA:</strong> Or tap the <strong>Share</strong> icon in Safari and choose{' '}
                    <strong>Add to Home Screen</strong>.
                  </p>
                </div>
              </div>
              {renderInstallGuideToggle('ios')}
            </article>
          )}

          {/* 3. WINDOWS CARD */}
          {isPlatformEnabled('windows') && (
            <article
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 flex flex-col justify-between gap-4 ${
                recommendedPlatform === 'windows'
                  ? 'border-[#087CEB] ring-2 ring-[#087CEB]/20'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 flex items-center justify-center">
                      <Monitor className="w-6 h-6 text-[#087CEB]" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-[#172033] dark:text-white">Windows</h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Windows 10 &amp; Windows 11 (x64 Desktop / Laptop)
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded">
                    Desktop
                  </span>
                </div>

                {renderPlatformMetadata(
                  windowsExeRelease || findRelease('windows', 'msix') || findRelease('windows', 'ms_store'),
                  platformMap.windows
                )}

                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  <strong>Requirements:</strong>{' '}
                  {platformMap.windows?.system_requirements || 'Windows 10/11 64-bit, 4 GB RAM, 200 MB free space.'}
                </div>

                <div className="space-y-2">
                  {renderPackageActionButton('windows', 'exe', 'Download Windows Installer (.exe)', true)}
                  {renderPackageActionButton('windows', 'msix', 'Download Windows MSIX Package')}
                  {renderPackageActionButton('windows', 'ms_store', 'Microsoft Store')}
                </div>
              </div>
              {renderInstallGuideToggle('windows')}
            </article>
          )}

          {/* 4. macOS CARD */}
          {isPlatformEnabled('macos') && (
            <article
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 flex flex-col justify-between gap-4 ${
                recommendedPlatform === 'macos'
                  ? 'border-[#087CEB] ring-2 ring-[#087CEB]/20'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
                      <Laptop className="w-6 h-6 text-[#172033] dark:text-white" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-[#172033] dark:text-white">macOS (MacBook &amp; iMac)</h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Universal Binary: Apple Silicon (M1–M4) &amp; Intel
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded">
                    {deviceProfile.macArchitecture || 'Universal'}
                  </span>
                </div>

                {renderPlatformMetadata(
                  macDmgRelease || findRelease('macos', 'pkg'),
                  platformMap.macos
                )}

                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  <strong>Compatibility:</strong> Native support for Apple Silicon (M-series) and Intel Macs running macOS
                  12+.
                </div>

                <div className="space-y-2">
                  {renderPackageActionButton('macos', 'dmg', 'Download macOS DMG', true)}
                  {renderPackageActionButton('macos', 'pkg', 'Download PKG Installer')}
                </div>
              </div>
              {renderInstallGuideToggle('macos')}
            </article>
          )}

          {/* 5. LINUX CARD */}
          {isPlatformEnabled('linux') && (
            <article
              className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 flex flex-col justify-between gap-4 ${
                recommendedPlatform === 'linux'
                  ? 'border-[#087CEB] ring-2 ring-[#087CEB]/20'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center">
                      <Terminal className="w-6 h-6 text-amber-600 dark:text-amber-400" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-[#172033] dark:text-white">Linux Desktop</h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Ubuntu, Debian, Fedora, RHEL &amp; Compatible Distros
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 rounded">
                    x64 Linux
                  </span>
                </div>

                {renderPlatformMetadata(
                  findRelease('linux', 'appimage') || findRelease('linux', 'deb') || findRelease('linux', 'rpm'),
                  platformMap.linux
                )}

                <div className="space-y-2">
                  {renderPackageActionButton('linux', 'appimage', 'Download AppImage', true)}
                  {renderPackageActionButton('linux', 'deb', 'Download DEB Package (Ubuntu / Debian)')}
                  {renderPackageActionButton('linux', 'rpm', 'Download RPM Package (Fedora / RHEL)')}
                </div>
              </div>
              {renderInstallGuideToggle('linux')}
            </article>
          )}

          {/* 6. CHROMEBOOK + WEB VERSION CARD */}
          <article
            className={`bg-white dark:bg-slate-900 rounded-2xl border p-5 flex flex-col justify-between gap-4 ${
              recommendedPlatform === 'chromebook' || recommendedPlatform === 'web'
                ? 'border-[#087CEB] ring-2 ring-[#087CEB]/20'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 flex items-center justify-center">
                    <Chrome className="w-6 h-6 text-[#087CEB]" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#172033] dark:text-white">Chromebook &amp; Web</h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Instant PWA Install &amp; Browser Access — Zero Download
                    </p>
                  </div>
                </div>
                <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded">
                  Live Now
                </span>
              </div>

              <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                <div className="font-bold text-[#172033] dark:text-white">Supported Browsers</div>
                <div className="flex flex-wrap gap-1.5">
                  {SUPPORTED_BROWSERS.map((b) => (
                    <span
                      key={b}
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded border ${
                        deviceProfile.browser === b
                          ? 'bg-[#EAF4FF] dark:bg-sky-950/60 text-[#087CEB] border-[#087CEB]'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {b}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => void handleInstallPWA()}
                  className="w-full inline-flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-lg transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <Download className="w-4 h-4" />
                    Install Seven Sunday ETMS (Chromebook / PWA)
                  </span>
                  <span className="text-[10px] font-mono opacity-90">
                    {isInstalled ? 'Installed' : 'Instant'}
                  </span>
                </button>

                {onOpenWeb && (
                  <button
                    type="button"
                    onClick={onOpenWeb}
                    className="w-full inline-flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-[#172033] dark:text-white bg-slate-100 dark:bg-slate-800 hover:bg-[#EAF4FF] border border-slate-200 dark:border-slate-700 rounded-lg transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Globe className="w-4 h-4 text-[#087CEB]" />
                      Open Seven Sunday ETMS in Browser
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">Web App</span>
                  </button>
                )}
              </div>
            </div>
            {renderInstallGuideToggle('chromebook')}
          </article>
        </section>
      )}

      {/* Release History & Changelog */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#172033] dark:text-white flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-[#087CEB]" />
              Release History, Channels &amp; Checksums
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Verified stable and beta releases published by Seven Sunday ETMS System Administration.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {(['All', 'Stable', 'Beta'] as const).map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setChannelFilter(ch)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                  channelFilter === ch
                    ? 'bg-[#18243A] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {ch}
              </button>
            ))}
          </div>
        </div>

        {filteredHistoryReleases.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 bg-[#F8FAFC] dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
            No native binary packages uploaded yet for this filter. The Progressive Web App (PWA) is live and ready to
            install immediately on all supported devices, and administrators can upload signed APK, EXE, DMG, AppImage,
            DEB, or RPM installers from System Admin → App &amp; Download Management.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 pr-4">Platform / Package</th>
                  <th className="py-2.5 pr-4">Version &amp; Channel</th>
                  <th className="py-2.5 pr-4">Release Date</th>
                  <th className="py-2.5 pr-4">Size</th>
                  <th className="py-2.5 pr-4">SHA-256</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredHistoryReleases.map((rel) => (
                  <tr key={rel.id} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40">
                    <td className="py-3 pr-4">
                      <div className="font-bold text-[#172033] dark:text-white">
                        {PACKAGE_LABELS[rel.package_type] || rel.package_type}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {rel.platform.toUpperCase()} · {rel.architecture || 'Universal'}
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <span className="font-mono font-bold text-[#172033] dark:text-white">v{rel.version}</span>
                      <span
                        className={`ml-2 px-1.5 py-0.5 text-[10px] font-bold rounded ${
                          rel.channel === 'Beta'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        }`}
                      >
                        {rel.channel}
                      </span>
                      {Boolean(rel.is_latest) && (
                        <span className="ml-1.5 px-1.5 py-0.5 text-[10px] font-bold bg-[#EAF4FF] text-[#087CEB] rounded">
                          Latest
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-4 font-mono text-slate-600 dark:text-slate-300">{rel.release_date}</td>
                    <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">{rel.file_size_label || '—'}</td>
                    <td className="py-3 pr-4 font-mono text-[10px] text-slate-500 max-w-[160px] truncate">
                      {rel.sha256_checksum || 'Store Managed'}
                    </td>
                    <td className="py-3 text-right">
                      {rel.download_url ? (
                        <a
                          href={rel.download_url}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-lg"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download
                        </a>
                      ) : rel.store_url || rel.testflight_url ? (
                        <a
                          href={rel.store_url || rel.testflight_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-[#087CEB] bg-[#EAF4FF] hover:bg-[#DBEAFE] rounded-lg"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open Link
                        </a>
                      ) : (
                        <span className="text-[11px] text-slate-400">Coming Soon</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Footer Legal & Privacy Links */}
      <footer className="flex flex-wrap items-center justify-between gap-3 px-2 py-3 text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800">
        <div>
          {companyName} · Official Seven Sunday ETMS Application Distribution
        </div>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setLegalModal('privacy')}
            className="font-semibold hover:text-[#087CEB] underline"
          >
            Privacy Policy
          </button>
          <button
            type="button"
            onClick={() => setLegalModal('terms')}
            className="font-semibold hover:text-[#087CEB] underline"
          >
            Terms of Use
          </button>
        </div>
      </footer>

      {/* iOS Safari Add-to-Home-Screen & Profile Guide Modal */}
      {showIOSModal && (
        <div className="fixed inset-0 z-50 bg-[#18243A]/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <img
                  src="/assets/aistudio/Seven_Sunday_app_icon_e967a609.png"
                  alt="Seven Sunday ETMS"
                  className="w-8 h-8 rounded-lg border border-slate-200 bg-white p-0.5 object-contain"
                />
                <h3 className="text-base font-bold text-[#172033] dark:text-white">
                  Install on iPhone or iPad
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSModal(false)}
                className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-[#EAF4FF] dark:bg-sky-950/40 border border-[#087CEB]/30 space-y-2">
              <div className="text-xs font-bold text-[#172033] dark:text-white">
                Option 1 — Direct iPhone App Profile Download
              </div>
              <a
                href={
                  iosProfileRelease?.download_url
                    ? `${iosProfileRelease.download_url}?os=${encodeURIComponent(deviceProfile.osLabel)}`
                    : iosWebclipUrl
                }
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                Download iPhone App (.mobileconfig)
              </a>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                After downloading, open <strong>Settings → Profile Downloaded → Install</strong> on your iPhone/iPad.
              </p>
            </div>
            <div className="text-xs font-bold text-[#172033] dark:text-white">
              Option 2 — Safari Add to Home Screen (Zero Download)
            </div>
            <ol className="list-decimal list-inside space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <li>
                Open <span className="font-mono font-semibold">{officialDownloadUrl}</span> in <strong>Safari</strong> on
                your iPhone or iPad.
              </li>
              <li>
                Tap the{' '}
                <span className="inline-flex items-center gap-1 font-bold text-[#172033] dark:text-white">
                  <Share className="w-3.5 h-3.5 text-[#087CEB]" /> Share
                </span>{' '}
                icon in the Safari toolbar.
              </li>
              <li>
                Scroll down and choose <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
              </li>
              <li>Launch Seven Sunday ETMS directly from your Home Screen in standalone full-screen mode.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="w-full py-2.5 text-xs font-bold text-white bg-[#18243A] hover:bg-[#243656] rounded-xl"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {/* Privacy Policy / Terms Modal */}
      {legalModal && (
        <div
          className="fixed inset-0 z-50 bg-[#18243A]/70 flex items-center justify-center p-4"
          onClick={() => setLegalModal(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-[#172033] dark:text-white">
                {legalModal === 'privacy'
                  ? 'Seven Sunday ETMS — Privacy Policy'
                  : 'Seven Sunday ETMS — Terms of Use'}
              </h3>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {legalModal === 'privacy' ? (
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
                <p>
                  {companyName} distributes Seven Sunday ETMS installers exclusively over HTTPS with verified SHA-256
                  checksums.
                </p>
                <p>
                  Download counters and PWA installation metrics track aggregate platform counts only (without collecting
                  personal passwords or device tracking identifiers on the public download page).
                </p>
                <p>
                  Authenticated ERP sessions, biometric time logs, payroll data, and offline IndexedDB caches remain
                  under your organization&apos;s security controls and role-based access governance.
                </p>
              </div>
            ) : (
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
                <p>
                  Seven Sunday ETMS mobile, desktop, and web clients are licensed strictly for authorized personnel and
                  corporate operations of {companyName} and its configured tenant branches.
                </p>
                <p>
                  Always verify installer integrity using the published SHA-256 checksum before sideloading enterprise
                  Android APK or desktop installer packages.
                </p>
              </div>
            )}
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="px-4 py-2 text-xs font-bold text-white bg-[#18243A] rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
