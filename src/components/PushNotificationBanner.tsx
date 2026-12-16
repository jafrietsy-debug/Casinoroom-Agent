import { Bell, BellOff, BellRing, CheckCircle2, Eye, EyeOff, Loader2, ShieldAlert, Smartphone, Trash2, Volume2, VolumeX } from 'lucide-react';
import {
  usePushPrivacyState,
  type PushDeviceRecord,
  type PushEnableResult,
} from '../services/pushNotificationService';
import { useNotificationSoundState } from '../services/notificationSoundService';
import { PWAInstallButton } from './PWAInstallButton';

interface PushNotificationSettingsPanelProps {
  role: 'admin' | 'player';
  enabled: boolean;
  permission: NotificationPermission | 'unsupported';
  supported: boolean;
  requiresIosHomeScreen: boolean;
  hasVapidKey: boolean;
  busy: boolean;
  feedback: { type: 'success' | 'error'; text: string } | null;
  serverConfigured?: boolean | null;
  serverDiagnosticDetail?: string | null;
  adminDevices?: PushDeviceRecord[];
  currentDeviceSubId?: string;
  onEnable: () => Promise<PushEnableResult | void> | void;
  onDisable: () => Promise<void> | void;
  onRemoveDevice?: (subId: string) => Promise<void> | void;
  onTestPush?: () => Promise<void> | void;
  testingPush?: boolean;
  onClose?: () => void;
}

export function PushNotificationSettingsPanel({
  role,
  enabled,
  permission,
  supported,
  requiresIosHomeScreen,
  hasVapidKey,
  busy,
  feedback,
  serverConfigured,
  serverDiagnosticDetail,
  adminDevices,
  currentDeviceSubId,
  onEnable,
  onDisable,
  onRemoveDevice,
  onTestPush,
  testingPush,
  onClose,
}: PushNotificationSettingsPanelProps) {
  const isDenied = permission === 'denied';
  const activeCount = adminDevices?.filter((d) => d.enabled).length || 0;
  const { soundEnabled, soundBlockedByAutoplay, toggleSound, testSound } =
    useNotificationSoundState(role);
  const { hidePreview, toggleHidePreview } = usePushPrivacyState(role);

  return (
    <div className="rounded-2xl bg-[#0C0919] border border-[#A855F7]/35 p-3.5 sm:p-4 space-y-3 text-xs shadow-xl">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
              enabled && permission === 'granted'
                ? 'bg-[#22C55E]/15 border-[#22C55E]/40 text-[#4ADE80]'
                : isDenied
                  ? 'bg-[#EF4444]/15 border-[#EF4444]/40 text-[#F87171]'
                  : 'bg-[#FFD24A]/15 border-[#FFD24A]/40 text-[#FFD24A]'
            }`}
          >
            {enabled && permission === 'granted' ? (
              <BellRing className="w-4 h-4" />
            ) : isDenied ? (
              <BellOff className="w-4 h-4" />
            ) : (
              <Bell className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-white truncate">
              {role === 'admin' ? 'Admin Push Alerts' : 'Instant Reply Alerts'}
            </p>
            <p className="text-[11px] text-[#A5A0BD]">
              {enabled && permission === 'granted'
                ? 'Active on this device (works when tab is closed)'
                : isDenied
                  ? 'Blocked by browser permission settings'
                  : requiresIosHomeScreen
                    ? 'Home Screen installation required on iPhone/iPad'
                    : 'Get instant alerts even when the site is closed'}
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-1 rounded-lg text-[11px] font-semibold text-[#A5A0BD] hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
          >
            Done
          </button>
        )}
      </div>

      {/* Missing iOS Home Screen install explanation */}
      {requiresIosHomeScreen && (
        <div className="rounded-xl bg-[#16102A] border border-[#A855F7]/35 p-3 space-y-2 text-[11px] text-[#E9D5FF]">
          <div className="flex items-center gap-1.5 font-bold text-[#FFD24A]">
            <Smartphone className="w-3.5 h-3.5 shrink-0" />
            <span>iOS 16.4+ Home Screen Required</span>
          </div>
          <p className="leading-relaxed text-[#D8D3EB]">
            Apple Safari only allows background push notifications after you tap{' '}
            <strong className="text-white">Share &rarr; Add to Home Screen</strong> and open MILON Hub from your Home Screen icon.
          </p>
          <PWAInstallButton compact />
        </div>
      )}

      {/* Explicit Permission Denied Explanation */}
      {isDenied && !requiresIosHomeScreen && (
        <div className="rounded-xl bg-[#EF4444]/12 border border-[#EF4444]/35 p-3 space-y-1.5 text-[11px] text-[#FECACA]">
          <div className="flex items-center gap-1.5 font-bold text-[#FCA5A5]">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>Browser Notifications Are Blocked</span>
          </div>
          <p className="leading-relaxed">
            You previously blocked notifications for this site. To turn them back on, open your browser or device site settings (lock icon next to the address bar on desktop/Android, or Settings &rarr; Notifications &rarr; MILON on iPhone/iPad), set <strong className="text-white">Notifications</strong> to <strong className="text-white">Allow</strong>, and reload the page.
          </p>
        </div>
      )}

      {/* Unsupported Browser Notice */}
      {!supported && !requiresIosHomeScreen && !isDenied && (
        <div className="rounded-xl bg-white/5 border border-white/10 p-3 text-[11px] text-[#C4C0D8] leading-relaxed">
          Push notifications require a modern browser (Chrome, Edge, Firefox, or iOS 16.4+ Safari Home Screen app) over HTTPS.
        </div>
      )}

      {/* Missing VAPID Key Notice */}
      {supported && !hasVapidKey && (
        <div className="rounded-xl bg-[#F59E0B]/12 border border-[#F59E0B]/35 p-3 text-[11px] text-[#FDE68A] leading-relaxed">
          Web Push VAPID key (<code className="font-mono">VITE_FIREBASE_VAPID_KEY</code>) is not configured yet. Add it from Firebase Console &rarr; Project Settings &rarr; Cloud Messaging to activate device registration.
        </div>
      )}

      {/* Admin Server Config Diagnostic */}
      {role === 'admin' && serverConfigured === false && (
        <div className="rounded-xl bg-[#F59E0B]/12 border border-[#F59E0B]/35 p-3 text-[11px] text-[#FDE68A] leading-relaxed">
          {serverDiagnosticDetail ||
            'Server push dispatch credentials (FIREBASE_SERVICE_ACCOUNT_JSON) still need to be configured for background delivery.'}
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl px-3 py-2 text-[11px] font-medium border ${
            feedback.type === 'success'
              ? 'bg-[#22C55E]/12 border-[#22C55E]/35 text-[#86EFAC]'
              : 'bg-[#EF4444]/12 border-[#EF4444]/35 text-[#FCA5A5]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Enable / Disable Controls */}
      <div className="flex flex-wrap items-center gap-2">
        {enabled && permission === 'granted' ? (
          <>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#22C55E]/15 border border-[#22C55E]/35 text-[#86EFAC] text-[11px] font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Notifications Enabled</span>
            </span>
            <button
              type="button"
              disabled={busy || testingPush}
              onClick={() => {
                void onDisable();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-[#EF4444]/20 border border-white/15 hover:border-[#EF4444]/40 text-xs font-semibold text-[#EAE6F7] hover:text-[#FCA5A5] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BellOff className="w-3.5 h-3.5" />}
              <span>Disable on This Device</span>
            </button>
            {role === 'admin' && onTestPush && (
              <button
                type="button"
                disabled={busy || testingPush}
                onClick={() => {
                  void onTestPush();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#A855F7]/20 hover:bg-[#A855F7]/30 border border-[#A855F7]/45 text-xs font-semibold text-[#E9D5FF] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {testingPush ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BellRing className="w-3.5 h-3.5" />
                )}
                <span>Send Test Alert</span>
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            disabled={busy || !supported || !hasVapidKey || isDenied}
            onClick={() => {
              void onEnable();
            }}
            className="milon-btn-gold inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold disabled:opacity-45 disabled:pointer-events-none cursor-pointer"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bell className="w-3.5 h-3.5" />}
            <span>Enable Notifications</span>
          </button>
        )}

        <PWAInstallButton compact />
      </div>

      {/* Custom Notification Sound Setting (ON/OFF + Autoplay Unlock) */}
      <div className="pt-2 border-t border-white/10 space-y-2">
        <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[#07050E] border border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-[#FFD24A] shrink-0" />
            ) : (
              <VolumeX className="w-4 h-4 text-[#8C8FA3] shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-white truncate">Notification Sound</p>
              <p className="text-[10px] text-[#8F8BA6] truncate">
                {soundEnabled ? 'Sound alert active (ON)' : 'Muted on this device (OFF)'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                void testSound();
              }}
              className="px-2.5 py-1 rounded-lg bg-white/8 hover:bg-white/15 text-[11px] font-semibold text-[#E4E1F2] cursor-pointer"
            >
              Test Sound
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={soundEnabled}
              onClick={() => {
                void toggleSound();
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition-colors cursor-pointer ${
                soundEnabled
                  ? 'bg-[#22C55E]/15 border-[#22C55E]/40 text-[#86EFAC]'
                  : 'bg-white/5 border-white/15 text-[#9B9EB2]'
              }`}
            >
              {soundEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {soundEnabled && soundBlockedByAutoplay && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[#F59E0B]/12 border border-[#F59E0B]/35 text-[11px] text-[#FDE68A]">
            <span>Browser blocked audio autoplay.</span>
            <button
              type="button"
              onClick={() => {
                void testSound();
              }}
              className="px-2.5 py-1 rounded-lg bg-[#FFD24A] hover:bg-[#FFE07D] text-[#05040A] font-extrabold shrink-0 cursor-pointer"
            >
              Enable Sound
            </button>
          </div>
        )}

        {/* Lock-Screen Privacy Preview Toggle */}
        <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[#07050E] border border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            {hidePreview ? (
              <EyeOff className="w-4 h-4 text-[#A5A0BD] shrink-0" />
            ) : (
              <Eye className="w-4 h-4 text-[#FFD24A] shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-white truncate">Lock-Screen Preview</p>
              <p className="text-[10px] text-[#8F8BA6] truncate">
                {hidePreview
                  ? 'Hidden (shows generic alert only)'
                  : 'Visible (shows short message preview)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={!hidePreview}
            onClick={() => toggleHidePreview(!hidePreview)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition-colors shrink-0 cursor-pointer ${
              !hidePreview
                ? 'bg-[#22C55E]/15 border-[#22C55E]/40 text-[#86EFAC]'
                : 'bg-white/5 border-white/15 text-[#9B9EB2]'
            }`}
          >
            {hidePreview ? 'HIDDEN' : 'SHOW'}
          </button>
        </div>
      </div>

      {/* Multi-device registered list for Admin */}
      {role === 'admin' && adminDevices && adminDevices.length > 0 && (
        <div className="pt-2 border-t border-white/10 space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#A5A0BD]">
            Registered Admin Devices ({activeCount} active)
          </p>
          <div className="space-y-1.5 max-h-36 overflow-y-auto milon-scroll">
            {adminDevices.map((dev) => {
              const isCurrent = dev.id === currentDeviceSubId;
              return (
                <div
                  key={dev.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#07050E] border border-white/8"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-white truncate">
                      {dev.deviceLabel}
                      {isCurrent && (
                        <span className="ml-1.5 text-[10px] text-[#FFD24A]">(This device)</span>
                      )}
                    </p>
                    <p className="text-[10px] text-[#8F8BA6]">
                      {dev.enabled ? 'Active' : 'Disabled'}
                    </p>
                  </div>
                  {onRemoveDevice && (
                    <button
                      type="button"
                      onClick={() => {
                        void onRemoveDevice(dev.id);
                      }}
                      aria-label={`Remove ${dev.deviceLabel}`}
                      className="p-1 rounded text-[#8F8BA6] hover:text-[#FCA5A5] hover:bg-[#EF4444]/15 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
