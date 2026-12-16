import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../services/pwaService';

export function PWAInstallButton({
  compact = false,
  className = '',
  onOpenInstallModal,
}: {
  compact?: boolean;
  className?: string;
  onOpenInstallModal?: () => void;
}) {
  const { isInstallable, isInstalled, isStandalone, isIOS, install } = usePWAInstall('player');
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || isStandalone) {
    return null;
  }

  if (onOpenInstallModal) {
    return (
      <button
        type="button"
        onClick={onOpenInstallModal}
        aria-label="Install MILON Gaming Hub app"
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#FFD24A]/45 bg-[#FFD24A]/12 hover:bg-[#FFD24A]/22 text-[#FFD24A] font-bold transition-colors cursor-pointer whitespace-nowrap ${
          compact ? 'px-2.5 py-2 text-xs min-h-[38px]' : 'px-3.5 py-2 text-xs min-h-[40px]'
        } ${className}`}
      >
        {isIOS ? (
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <Download className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>Install App</span>
      </button>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          void install();
        }}
        aria-label="Install MILON Gaming Hub app"
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#FFD24A]/45 bg-[#FFD24A]/12 hover:bg-[#FFD24A]/22 text-[#FFD24A] font-bold transition-colors cursor-pointer ${
          compact ? 'px-2.5 py-2 text-xs min-h-[38px]' : 'px-3.5 py-2 text-xs min-h-[40px]'
        } ${className}`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Install MILON Hub on iPhone or iPad"
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#A855F7]/45 bg-[#A855F7]/12 hover:bg-[#A855F7]/22 text-[#E9D5FF] font-bold transition-colors cursor-pointer ${
            compact ? 'px-2.5 py-2 text-xs min-h-[38px]' : 'px-3.5 py-2 text-xs min-h-[40px]'
          } ${className}`}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span>Add App</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-pwa-install-title"
            className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div className="milon-glass rounded-2xl max-w-sm w-full p-6 space-y-4 border-[#FFD24A]/35 shadow-2xl">
              <div className="flex items-center justify-between gap-3">
                <h3 id="ios-pwa-install-title" className="font-display text-base font-bold milon-gold-gradient">
                  Install MILON Hub on iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close installation guide"
                  className="p-1.5 rounded-lg text-[#A6A8B8] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-[#C4C0D8] leading-relaxed">
                Install MILON Hub to your Home Screen for one-tap access and iOS 16.4+ background push notifications:
              </p>
              <ol className="space-y-2 text-xs text-[#EAE6F7] bg-[#0B0917] border border-white/10 rounded-xl p-3.5">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#FFD24A]">1.</span>
                  <span>
                    Tap the <strong className="inline-flex items-center gap-1 text-white"><Share className="w-3.5 h-3.5 text-[#60A5FA]" /> Share</strong> button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#FFD24A]">2.</span>
                  <span>
                    Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#FFD24A]">3.</span>
                  <span>
                    Open <strong className="text-white">MILON Hub</strong> from your Home Screen and tap <strong className="text-[#FFD24A]">Enable Notifications</strong>.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="milon-btn-gold w-full py-2.5 rounded-xl text-xs font-extrabold cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-2 rounded-xl bg-[#1A1308]/95 border border-[#F59E0B]/50 px-3 py-2 text-xs font-semibold text-[#FDE68A] shadow-xl backdrop-blur-sm"
    >
      <span className="w-2 h-2 rounded-full bg-[#F59E0B] animate-pulse shrink-0" />
      <span>Offline Mode &mdash; Reconnecting when online</span>
    </div>
  );
}
