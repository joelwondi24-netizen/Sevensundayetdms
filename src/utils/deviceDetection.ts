import type { AppPlatformId } from '../types';

export type DetectedBrowserName =
  | 'Google Chrome'
  | 'Microsoft Edge'
  | 'Safari'
  | 'Firefox'
  | 'Opera'
  | 'Samsung Internet'
  | 'Brave'
  | 'Unknown Browser';

export interface SmartDeviceProfile {
  platform: AppPlatformId;
  deviceType: 'smartphone' | 'tablet' | 'desktop';
  osLabel: string;
  deviceBrandHint: string;
  browser: DetectedBrowserName;
  macArchitecture: 'Apple Silicon / Universal' | 'Intel / Universal' | null;
  isIOS: boolean;
  isAndroid: boolean;
  isMobileOrTablet: boolean;
  supportsBeforeInstallPromptLikely: boolean;
  recommendedHeadline: string;
  recommendedDetail: string;
}

export function detectVisitorDevice(): SmartDeviceProfile {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return {
      platform: 'web',
      deviceType: 'desktop',
      osLabel: 'Web Browser',
      deviceBrandHint: 'Desktop',
      browser: 'Google Chrome',
      macArchitecture: null,
      isIOS: false,
      isAndroid: false,
      isMobileOrTablet: false,
      supportsBeforeInstallPromptLikely: true,
      recommendedHeadline: 'Open Seven Sunday ETMS Web or Install PWA',
      recommendedDetail: 'Install directly as a standalone desktop web app or use in browser.',
    };
  }

  const ua = navigator.userAgent || '';
  const platformStr = (navigator.platform || '').toLowerCase();
  const maxTouch = navigator.maxTouchPoints || 0;
  const width = window.innerWidth || 1280;

  // Browser detection (order matters because Chrome/Safari tokens appear in other UAs)
  let browser: DetectedBrowserName = 'Unknown Browser';
  const navWithBrave = navigator as Navigator & { brave?: { isBrave?: () => Promise<boolean> } };
  if (/SamsungBrowser/i.test(ua)) {
    browser = 'Samsung Internet';
  } else if (/EdgA?|EdgiOS/i.test(ua)) {
    browser = 'Microsoft Edge';
  } else if (/OPR|Opera/i.test(ua)) {
    browser = 'Opera';
  } else if (/Firefox|FxiOS/i.test(ua)) {
    browser = 'Firefox';
  } else if (navWithBrave.brave || /Brave/i.test(ua)) {
    browser = 'Brave';
  } else if (/Chrome|CriOS/i.test(ua) && !/Edg|OPR|SamsungBrowser/i.test(ua)) {
    browser = 'Google Chrome';
  } else if (/Safari/i.test(ua) && !/Chrome|CriOS|Android/i.test(ua)) {
    browser = 'Safari';
  }

  const isIPadOSDesktopUA = platformStr === 'macintel' && maxTouch > 1;
  const isIPhone = /iPhone|iPod/i.test(ua);
  const isIPad = /iPad/i.test(ua) || isIPadOSDesktopUA;
  const isIOS = (isIPhone || isIPad) && !(window as Window & { MSStream?: unknown }).MSStream;
  const isCrOS = /\bCrOS\b/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isWindows = /Windows NT/i.test(ua);
  const isMac = !isIOS && (/Macintosh|Mac OS X/i.test(ua) || platformStr.includes('mac'));
  const isLinux = !isAndroid && !isCrOS && (/Linux|X11/i.test(ua) || platformStr.includes('linux'));

  if (isAndroid) {
    let brand = 'Android Device';
    if (/SM-|Samsung|Galaxy/i.test(ua)) brand = 'Samsung Galaxy';
    else if (/Pixel/i.test(ua)) brand = 'Google Pixel';
    else if (/HUAWEI|HarmonyOS|HMSCore/i.test(ua)) brand = 'Huawei';

    const isTablet = !/Mobile/i.test(ua) || width >= 768;
    return {
      platform: 'android',
      deviceType: isTablet ? 'tablet' : 'smartphone',
      osLabel: isTablet ? 'Android Tablet' : 'Android Smartphone',
      deviceBrandHint: brand,
      browser,
      macArchitecture: null,
      isIOS: false,
      isAndroid: true,
      isMobileOrTablet: true,
      supportsBeforeInstallPromptLikely: ['Google Chrome', 'Microsoft Edge', 'Samsung Internet', 'Opera', 'Brave'].includes(browser),
      recommendedHeadline: `Recommended for ${brand} (${isTablet ? 'Tablet' : 'Phone'})`,
      recommendedDetail: 'Download the official signed Android APK, open Google Play when listed, or install as an Android PWA.',
    };
  }

  if (isIOS) {
    const label = isIPad ? 'iPad (iPadOS)' : 'iPhone (iOS)';
    return {
      platform: 'ios',
      deviceType: isIPad ? 'tablet' : 'smartphone',
      osLabel: label,
      deviceBrandHint: isIPad ? 'Apple iPad' : 'Apple iPhone',
      browser,
      macArchitecture: null,
      isIOS: true,
      isAndroid: false,
      isMobileOrTablet: true,
      supportsBeforeInstallPromptLikely: false,
      recommendedHeadline: `Recommended for ${label}`,
      recommendedDetail:
        'Download the direct iPhone App Profile (.mobileconfig), install Over-the-Air (.ipa) or App Store when published, or tap Share → Add to Home Screen in Safari.',
    };
  }

  if (isCrOS) {
    return {
      platform: 'chromebook',
      deviceType: 'desktop',
      osLabel: 'Chromebook (ChromeOS)',
      deviceBrandHint: 'Chromebook',
      browser: browser === 'Unknown Browser' ? 'Google Chrome' : browser,
      macArchitecture: null,
      isIOS: false,
      isAndroid: false,
      isMobileOrTablet: false,
      supportsBeforeInstallPromptLikely: true,
      recommendedHeadline: 'Recommended for Chromebook (ChromeOS)',
      recommendedDetail: 'Install Seven Sunday ETMS directly as a standalone ChromeOS Progressive Web App.',
    };
  }

  if (isWindows) {
    const winVer = /Windows NT 10\.0/i.test(ua) ? 'Windows 10 / 11' : 'Windows';
    return {
      platform: 'windows',
      deviceType: 'desktop',
      osLabel: winVer,
      deviceBrandHint: 'Windows PC',
      browser,
      macArchitecture: null,
      isIOS: false,
      isAndroid: false,
      isMobileOrTablet: false,
      supportsBeforeInstallPromptLikely: ['Google Chrome', 'Microsoft Edge', 'Opera', 'Brave'].includes(browser),
      recommendedHeadline: `Recommended for ${winVer}`,
      recommendedDetail: 'Download the Windows Installer (.exe / .msix) when published or install immediately via Edge / Chrome PWA.',
    };
  }

  if (isMac) {
    let macArch: 'Apple Silicon / Universal' | 'Intel / Universal' = 'Apple Silicon / Universal';
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl');
      if (gl) {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          const renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
          if (/Intel/i.test(renderer)) macArch = 'Intel / Universal';
        }
      }
    } catch {
      // ignore WebGL hint fallback
    }
    return {
      platform: 'macos',
      deviceType: 'desktop',
      osLabel: 'macOS (MacBook / iMac)',
      deviceBrandHint: `Mac (${macArch})`,
      browser,
      macArchitecture: macArch,
      isIOS: false,
      isAndroid: false,
      isMobileOrTablet: false,
      supportsBeforeInstallPromptLikely: ['Google Chrome', 'Microsoft Edge', 'Opera', 'Brave'].includes(browser),
      recommendedHeadline: 'Recommended for macOS (MacBook / iMac)',
      recommendedDetail: 'Download the macOS DMG/PKG package when published, install via Chrome/Edge PWA, or add to Dock in Safari.',
    };
  }

  if (isLinux) {
    return {
      platform: 'linux',
      deviceType: 'desktop',
      osLabel: 'Linux (Ubuntu / Debian / Fedora)',
      deviceBrandHint: 'Linux Desktop',
      browser,
      macArchitecture: null,
      isIOS: false,
      isAndroid: false,
      isMobileOrTablet: false,
      supportsBeforeInstallPromptLikely: ['Google Chrome', 'Microsoft Edge', 'Opera', 'Brave'].includes(browser),
      recommendedHeadline: 'Recommended for Linux',
      recommendedDetail: 'Download the AppImage, DEB, or RPM package when published, or install the PWA in Chrome / Brave.',
    };
  }

  return {
    platform: 'web',
    deviceType: 'desktop',
    osLabel: 'Web Browser',
    deviceBrandHint: browser,
    browser,
    macArchitecture: null,
    isIOS: false,
    isAndroid: false,
    isMobileOrTablet: false,
    supportsBeforeInstallPromptLikely: ['Google Chrome', 'Microsoft Edge', 'Opera', 'Brave'].includes(browser),
    recommendedHeadline: 'Use Seven Sunday ETMS Web or Install PWA',
    recommendedDetail: 'Open directly in your browser or install as a standalone app.',
  };
}
