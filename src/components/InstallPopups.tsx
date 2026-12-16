import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Gift,
  Info,
  PlusSquare,
  Share,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import type { HubPublicConfig } from '../types';
import {
  dismissInstallPopup,
  hasDismissedInstallPopup,
  markAppInstalled,
  usePWAInstall,
} from '../services/pwaService';
import { recordPwaInstallEvent } from '../services/hubFeaturesService';

interface PlayerInstallPopupProps {
  config: HubPublicConfig;
  playerId: string | null;
  forceOpen: boolean;
  onCloseForceOpen: () => void;
  onOpenBenefits: () => void;
}

export function PlayerInstallPopup({
  config,
  playerId,
  forceOpen,
  onCloseForceOpen,
  onOpenBenefits,
}: PlayerInstallPopupProps) {
  const { isInstallable, isInstalled, isStandalone, isIOS, platform, browserName, install } =
    usePWAInstall('player');
  const [autoVisible, setAutoVisible] = useState(false);
  const [manualStepsOpen, setManualStepsOpen] = useState(false);
  const [justInstalledBanner, setJustInstalledBanner] = useState(false);
  const [dismissNotice, setDismissNotice] = useState<string | null>(null);

  useEffect(() => {
    if (isStandalone) {
      void recordPwaInstallEvent({ role: 'player', isStandalone: true, playerId });
    }
  }, [isStandalone, playerId]);

  useEffect(() => {
    if (!config.playerInstallPopupEnabled || isInstalled || isStandalone) {
      setAutoVisible(false);
      return;
    }
    if (hasDismissedInstallPopup('player')) {
      return;
    }
    const timer = window.setTimeout(() => {
      setAutoVisible(true);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [config.playerInstallPopupEnabled, isInstalled, isStandalone]);

  const visible = forceOpen || (autoVisible && config.playerInstallPopupEnabled && !isInstalled && !isStandalone);

  const handleClose = (markDismissed: boolean) => {
    if (markDismissed) {
      dismissInstallPopup('player');
    }
    setAutoVisible(false);
    setManualStepsOpen(false);
    setDismissNotice(null);
    onCloseForceOpen();
  };

  const handleInstallClick = async () => {
    setDismissNotice(null);
    if (isIOS) {
      setManualStepsOpen(true);
      return;
    }

    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        markAppInstalled('player');
        void recordPwaInstallEvent({ role: 'player', isStandalone: false, playerId });
        setJustInstalledBanner(true);
        setManualStepsOpen(false);
      } else if (outcome === 'dismissed') {
        setDismissNotice('Installation prompt was dismissed. You can install anytime from the menu.');
      }
      return;
    }

    setManualStepsOpen(true);
  };

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-install-popup-title"
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4"
    >
      <div className="milon-glass rounded-2xl w-full max-w-md border-[#FFD24A]/40 shadow-[0_24px_70px_rgba(0,0,0,0.9)] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#1A1230] via-[#100C1D] to-[#231807] border-b border-white/10 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="MILON Gaming Hub App Icon"
              className="w-12 h-12 rounded-xl border border-[#FFD24A]/45 shadow-md shrink-0"
            />
            <div className="min-w-0">
              <h2
                id="player-install-popup-title"
                className="font-display text-base sm:text-lg font-extrabold milon-gold-gradient leading-tight"
              >
                Install MILON Gaming Hub
              </h2>
              <p className="text-xs text-[#C4C0D8] mt-0.5 leading-snug">
                Install our app for quick access and a better gaming experience.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleClose(true)}
            aria-label="Close installation prompt"
            className="p-1.5 rounded-lg text-[#9B9EB2] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {config.installBonusEnabled && (
            <div className="rounded-xl bg-gradient-to-br from-[#FFD24A]/14 via-[#171128] to-[#EC4899]/10 border border-[#FFD24A]/35 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#FFD24A] tracking-wide uppercase">
                  <Gift className="w-4 h-4 shrink-0" />
                  <span>{config.installBonusPercentage}% FIRST-TIME APP INSTALLATION BONUS</span>
                </span>
              </div>
              <p className="text-[11px] text-[#E6E2F5] leading-relaxed">
                Install the app and claim once inside the installed app to unlock your welcome
                bonus plus exclusive{' '}
                <strong className="text-[#86EFAC] inline-flex items-center gap-1">
                  <Clock className="w-3 h-3 inline" /> {config.bonusCashoutTimeText}
                </strong>{' '}
                priority bonus cashout processing.
              </p>
              <button
                type="button"
                onClick={() => {
                  handleClose(false);
                  onOpenBenefits();
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FFD24A] hover:underline cursor-pointer"
              >
                <Info className="w-3 h-3" />
                <span>View Bonus Terms &amp; Claim Status</span>
              </button>
            </div>
          )}

          {justInstalledBanner && (
            <div className="rounded-xl bg-[#22C55E]/15 border border-[#22C55E]/40 p-3.5 text-xs text-[#BBF7D0] space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-[#86EFAC]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>App Installation Started!</span>
              </div>
              <p className="text-[11px] leading-relaxed">
                Open <strong>MILON</strong> from your Home Screen or Desktop to verify your install
                and claim your {config.installBonusPercentage}% First-Time Installation Bonus.
              </p>
            </div>
          )}

          {dismissNotice && (
            <p className="text-[11px] text-[#FDE68A] bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg px-3 py-2">
              {dismissNotice}
            </p>
          )}

          {/* Device-specific installation guide */}
          {isIOS ? (
            <div className="rounded-xl bg-[#0B0917] border border-[#A855F7]/35 p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#E9D5FF]">
                <Smartphone className="w-4 h-4 text-[#C084FC]" />
                <span>iPhone / iPad Safari Installation</span>
              </div>
              <ol className="space-y-2 text-xs text-[#E4E1F2]">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#FFD24A]">1.</span>
                  <span>
                    Open <strong className="text-white">MILON Gaming Hub</strong> in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#FFD24A]">2.</span>
                  <span>
                    Tap the{' '}
                    <strong className="inline-flex items-center gap-1 text-white">
                      <Share className="w-3.5 h-3.5 text-[#60A5FA]" /> Share
                    </strong>{' '}
                    button in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#FFD24A]">3.</span>
                  <span>
                    Select{' '}
                    <strong className="inline-flex items-center gap-1 text-white">
                      <PlusSquare className="w-3.5 h-3.5 text-[#FFD24A]" /> Add to Home Screen
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#FFD24A]">4.</span>
                  <span>
                    Tap <strong className="text-white">Add</strong> to complete installation.
                  </span>
                </li>
              </ol>
            </div>
          ) : (
            manualStepsOpen && (
              <div className="rounded-xl bg-[#0B0917] border border-white/12 p-3.5 space-y-2 text-xs text-[#DCD8EC]">
                <p className="font-bold text-white">
                  Install in {browserName} ({platform === 'android' ? 'Android' : platform === 'mac' ? 'Mac' : platform === 'windows' ? 'Windows PC' : 'Desktop'})
                </p>
                {platform === 'android' ? (
                  <p className="text-[11px] leading-relaxed text-[#B8B4CC]">
                    Tap your browser&apos;s <strong className="text-white">Menu (&vellip;)</strong> icon and
                    choose <strong className="text-[#FFD24A]">Install app</strong> or{' '}
                    <strong className="text-[#FFD24A]">Add to Home screen</strong>.
                  </p>
                ) : platform === 'mac' && browserName === 'Safari' ? (
                  <p className="text-[11px] leading-relaxed text-[#B8B4CC]">
                    In Safari on macOS, click <strong className="text-white">File &rarr; Add to Dock</strong>{' '}
                    (or the Share button &rarr; <strong className="text-[#FFD24A]">Add to Dock</strong>) to
                    install MILON Gaming Hub.
                  </p>
                ) : (
                  <p className="text-[11px] leading-relaxed text-[#B8B4CC]">
                    Click the <strong className="text-[#FFD24A]">Install App</strong> icon in your
                    address bar or open browser menu &rarr;{' '}
                    <strong className="text-white">Save and share / Install MILON Gaming Hub</strong>.
                  </p>
                )}
              </div>
            )
          )}

          {/* Action Buttons */}
          <div className="flex items-center gap-2.5 pt-1">
            {!justInstalledBanner && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="milon-btn-gold flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold tracking-wide cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>INSTALL NOW</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleClose(true)}
              className="px-4 py-2.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-[#D6D3E6] hover:text-white transition-colors cursor-pointer"
            >
              {justInstalledBanner ? 'Done' : 'Maybe Later'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface AdminInstallPopupProps {
  enabledByAdminSettings: boolean;
  isAuthenticatedAdmin: boolean;
}

export function AdminInstallPopup({
  enabledByAdminSettings,
  isAuthenticatedAdmin,
}: AdminInstallPopupProps) {
  const { isInstallable, isInstalled, isStandalone, isIOS, platform, browserName, install } =
    usePWAInstall('admin');
  const [visible, setVisible] = useState(false);
  const [manualStepsOpen, setManualStepsOpen] = useState(false);
  const [installedNotice, setInstalledNotice] = useState(false);

  useEffect(() => {
    if (isStandalone && isAuthenticatedAdmin) {
      void recordPwaInstallEvent({ role: 'admin', isStandalone: true });
    }
  }, [isStandalone, isAuthenticatedAdmin]);

  useEffect(() => {
    if (!isAuthenticatedAdmin || !enabledByAdminSettings || isInstalled || isStandalone) {
      setVisible(false);
      return;
    }
    if (hasDismissedInstallPopup('admin')) {
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), 1200);
    return () => window.clearTimeout(timer);
  }, [isAuthenticatedAdmin, enabledByAdminSettings, isInstalled, isStandalone]);

  if (!visible || !isAuthenticatedAdmin) return null;

  const handleDismiss = () => {
    dismissInstallPopup('admin');
    setVisible(false);
  };

  const handleInstallAdmin = async () => {
    if (isIOS) {
      setManualStepsOpen(true);
      return;
    }
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        markAppInstalled('admin');
        void recordPwaInstallEvent({ role: 'admin', isStandalone: false });
        setInstalledNotice(true);
        setManualStepsOpen(false);
      }
      return;
    }
    setManualStepsOpen(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-install-popup-title"
      className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="milon-glass rounded-2xl w-full max-w-md border-[#FFD24A]/45 shadow-[0_24px_70px_rgba(0,0,0,0.92)] overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-[#1A1308] via-[#0F0C1A] to-[#1D1230] border-b border-white/10 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/admin-pwa-192x192.png"
              alt="MILON Admin Panel App Icon"
              className="w-12 h-12 rounded-xl border border-[#FFD24A]/55 shadow-md shrink-0"
            />
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#FFD24A]">
                <ShieldCheck className="w-3 h-3" />
                <span>Verified Admin App</span>
              </span>
              <h2
                id="admin-install-popup-title"
                className="font-display text-base font-extrabold text-white leading-snug mt-0.5"
              >
                Would you like to install MILON Gaming Hub Admin Panel?
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close Admin Panel install prompt"
            className="p-1.5 rounded-lg text-[#9B9EB2] hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-[#C8C5DA] leading-relaxed">
            Install your Admin Panel on this device for quick and easy access.
          </p>

          {installedNotice && (
            <div className="rounded-xl bg-[#22C55E]/15 border border-[#22C55E]/40 p-3 text-xs text-[#86EFAC] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>MILON Admin Panel installation triggered. Launch from your Home Screen or Desktop.</span>
            </div>
          )}

          {isIOS ? (
            <div className="rounded-xl bg-[#0B0917] border border-[#FFD24A]/30 p-3.5 space-y-2 text-xs text-[#E4E1F2]">
              <p className="font-bold text-[#FFD24A]">iPhone / iPad Safari Admin Install</p>
              <ol className="space-y-1.5 text-[11px]">
                <li>1. Open this verified Admin URL in Safari.</li>
                <li>2. Tap the Share button in Safari.</li>
                <li>3. Select Add to Home Screen (&ldquo;MILON Admin&rdquo;).</li>
                <li>4. Tap Add to complete installation.</li>
              </ol>
            </div>
          ) : (
            manualStepsOpen && (
              <div className="rounded-xl bg-[#0B0917] border border-white/12 p-3.5 space-y-1.5 text-[11px] text-[#C8C5DA]">
                <p className="font-bold text-white">Install Admin Panel in {browserName}</p>
                {platform === 'android' ? (
                  <p>
                    Open Chrome menu (&vellip;) and tap <strong>Install app</strong> or{' '}
                    <strong>Add to Home screen</strong> while on <code className="text-[#FFD24A]">/admin</code>.
                  </p>
                ) : (
                  <p>
                    Click the <strong>Install</strong> button in your browser&apos;s address bar or menu
                    to save <strong>MILON Gaming Hub Admin</strong> separately from the player app.
                  </p>
                )}
              </div>
            )
          )}

          <div className="flex items-center gap-2.5 pt-1">
            {!installedNotice && (
              <button
                type="button"
                onClick={handleInstallAdmin}
                className="milon-btn-gold flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold tracking-wide cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>INSTALL ADMIN PANEL</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDismiss}
              className="px-4 py-2.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-[#D6D3E6] hover:text-white cursor-pointer"
            >
              {installedNotice ? 'Close' : 'Maybe Later'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
