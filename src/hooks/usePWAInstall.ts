import { useCallback, useEffect, useState } from 'react';
import { detectVisitorDevice, type SmartDeviceProfile } from '../utils/deviceDetection';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

declare global {
  interface Window {
    __ssDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
    __ssUpdateSW?: (reloadPage?: boolean) => Promise<void>;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? window.__ssDeferredInstallPrompt || null : null
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
    );
  });
  const [updateReady, setUpdateReady] = useState<boolean>(false);
  const [deviceProfile] = useState<SmartDeviceProfile>(() => detectVisitorDevice());

  useEffect(() => {
    const media = window.matchMedia('(display-mode: standalone)');
    const onDisplayChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) setIsInstalled(true);
    };

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__ssDeferredInstallPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const onInstalled = () => {
      window.__ssDeferredInstallPrompt = null;
      setIsInstalled(true);
      setDeferredPrompt(null);
      fetch('/api/app-downloads/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_type: 'pwa_install',
          platform: deviceProfile.platform,
          package_type: 'pwa',
        }),
      }).catch(() => {});
    };

    const onUpdateAvailable = () => {
      setUpdateReady(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener('sevensunday:pwa-update-available', onUpdateAvailable);
    media.addEventListener?.('change', onDisplayChange);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('sevensunday:pwa-update-available', onUpdateAvailable);
      media.removeEventListener?.('change', onDisplayChange);
    };
  }, [deviceProfile.platform]);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEv = deferredPrompt || window.__ssDeferredInstallPrompt;
    if (!promptEv) return 'unavailable';
    await promptEv.prompt();
    const choice = await promptEv.userChoice;
    if (choice.outcome === 'accepted') {
      setIsInstalled(true);
    }
    window.__ssDeferredInstallPrompt = null;
    setDeferredPrompt(null);
    return choice.outcome;
  }, [deferredPrompt]);

  const applyUpdate = useCallback(async () => {
    if (window.__ssUpdateSW) {
      await window.__ssUpdateSW(true);
    } else {
      window.location.reload();
    }
  }, []);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS: deviceProfile.isIOS,
    deviceProfile,
    updateReady,
    install,
    applyUpdate,
  };
}

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return online;
}
