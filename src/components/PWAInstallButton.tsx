import React, { useState } from 'react';
import { Download, RefreshCw, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ onOpenDownloadCenter?: () => void }> = ({
  onOpenDownloadCenter,
}) => {
  const { isInstallable, isInstalled, isIOS, updateReady, install, applyUpdate } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  return (
    <>
      {updateReady && (
        <button
          type="button"
          onClick={() => void applyUpdate()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          title="A newer version of Seven Sunday ETMS is ready"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Update Ready</span>
        </button>
      )}

      {!isInstalled && (isInstallable || isIOS) && (
        <button
          type="button"
          onClick={() => (isIOS ? setShowIOSGuide(true) : void install())}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#18243A] hover:bg-[#243656] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
          Install App
        </button>
      )}

      {!isInstalled && !isInstallable && !isIOS && onOpenDownloadCenter && (
        <button
          type="button"
          onClick={onOpenDownloadCenter}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#172033] dark:text-slate-200 bg-[#F8FAFC] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#087CEB] rounded-lg transition-colors whitespace-nowrap shrink-0"
          title="Download Seven Sunday ETMS for Android, iOS, Windows, Mac, Linux & Chromebook"
        >
          <Smartphone className="w-3.5 h-3.5 text-[#087CEB]" />
          <span className="hidden md:inline">Get App</span>
        </button>
      )}

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 bg-[#18243A]/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-sm w-full p-5 space-y-3 shadow-lg">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img
                  src="/assets/aistudio/Seven_Sunday_app_icon_e967a609.png"
                  alt="Seven Sunday ETMS"
                  className="w-7 h-7 rounded-md object-contain bg-white border border-slate-200 p-0.5"
                />
                <h3 className="text-sm font-bold text-[#172033] dark:text-white">Install Seven Sunday ETMS</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-white rounded-lg"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              On Safari for iPhone or iPad, tap the{' '}
              <span className="inline-flex items-center gap-1 font-semibold text-[#172033] dark:text-white">
                <Share className="w-3.5 h-3.5" /> Share
              </span>{' '}
              button in the toolbar, then scroll down and tap <strong>Add to Home Screen</strong> to install Seven Sunday ETMS.
            </p>
            <div className="flex gap-2">
              {onOpenDownloadCenter && (
                <button
                  type="button"
                  onClick={() => {
                    setShowIOSGuide(false);
                    onOpenDownloadCenter();
                  }}
                  className="flex-1 py-2 text-xs font-semibold text-[#172033] dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg"
                >
                  Download Center
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="flex-1 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-lg"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC<{ pendingCount: number }> = ({ pendingCount }) => {
  const isOnline = useOnlineStatus();

  if (isOnline && pendingCount === 0) return null;

  return (
    <div
      className={`no-print px-4 py-2 text-xs font-medium flex items-center justify-center gap-2 border-b ${
        !isOnline
          ? 'bg-[#EAF4FF] dark:bg-amber-950/60 text-[#18243A] dark:text-amber-200 border-[#087CEB]'
          : 'bg-[#18243A] text-[#38BDF8] border-[#087CEB]/35'
      }`}
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      {!isOnline ? (
        <span>
          Offline Mode Active — Reading cached records from IndexedDB. New changes will queue ({pendingCount} pending) and sync automatically when online.
        </span>
      ) : (
        <span>Reconnected — Syncing {pendingCount} queued offline change(s) to Seven Sunday SQLite server...</span>
      )}
    </div>
  );
};
