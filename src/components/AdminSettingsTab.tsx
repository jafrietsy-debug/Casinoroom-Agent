import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Gift,
  Loader2,
  Monitor,
  Save,
  Settings,
  ShieldCheck,
  Smartphone,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  BonusClaimRecord,
  BonusClaimStatus,
  CashoutRequestRecord,
  CashoutStatus,
  ConversationRecord,
  HubPublicConfig,
  InstallEligibilityRule,
  InstallEventRecord,
  InstallStatsRecord,
} from '../types';
import {
  saveHubPublicConfig,
  updateBonusClaimStatus,
  updateCashoutRequestAdmin,
} from '../services/hubFeaturesService';

interface AdminSettingsTabProps {
  adminEmail: string;
  canManageChat: boolean;
  canManagePlatforms: boolean;
  conversations: ConversationRecord[];
  hubConfig: HubPublicConfig;
  installStats: InstallStatsRecord;
  installEvents: InstallEventRecord[];
  bonusClaims: BonusClaimRecord[];
  cashoutRequests: CashoutRequestRecord[];
  onJumpToChatFilter: (filter: 'all' | 'trash' | 'unread') => void;
}

type SettingsSection = 'all' | 'players' | 'installs' | 'bonus' | 'cashout';
type CashoutFilter = 'all' | CashoutStatus;

export function AdminSettingsTab({
  adminEmail,
  canManageChat,
  canManagePlatforms,
  conversations,
  hubConfig,
  installStats,
  installEvents,
  bonusClaims,
  cashoutRequests,
  onJumpToChatFilter,
}: AdminSettingsTabProps) {
  const [section, setSection] = useState<SettingsSection>('all');

  // Draft settings state synced with Firestore hubConfig
  const [playerPopupEnabled, setPlayerPopupEnabled] = useState(hubConfig.playerInstallPopupEnabled);
  const [adminPopupEnabled, setAdminPopupEnabled] = useState(hubConfig.adminInstallPopupEnabled);
  const [bonusEnabled, setBonusEnabled] = useState(hubConfig.installBonusEnabled);
  const [bonusPct, setBonusPct] = useState(String(hubConfig.installBonusPercentage));
  const [bonusRule, setBonusRule] = useState<InstallEligibilityRule>(
    hubConfig.installBonusEligibilityRule,
  );
  const [bonusTerms, setBonusTerms] = useState(hubConfig.installBonusTerms);
  const [wageringTerms, setWageringTerms] = useState(hubConfig.installBonusWageringTerms);
  const [standardCashoutTime, setStandardCashoutTime] = useState(
    hubConfig.standardCashoutTimeText,
  );
  const [bonusCashoutTime, setBonusCashoutTime] = useState(hubConfig.bonusCashoutTimeText);

  const [savingConfig, setSavingConfig] = useState(false);
  const [configFeedback, setConfigFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Bonus claims review state
  const [claimNotes, setClaimNotes] = useState<Record<string, string>>({});
  const [updatingClaimId, setUpdatingClaimId] = useState<string | null>(null);
  const [claimFeedback, setClaimFeedback] = useState<string | null>(null);

  // Cashout review state
  const [cashoutFilter, setCashoutFilter] = useState<CashoutFilter>('all');
  const [cashoutEdits, setCashoutEdits] = useState<
    Record<string, { status: CashoutStatus; isPaid: boolean; adminNote: string }>
  >({});
  const [updatingCashoutId, setUpdatingCashoutId] = useState<string | null>(null);
  const [cashoutFeedback, setCashoutFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setPlayerPopupEnabled(hubConfig.playerInstallPopupEnabled);
    setAdminPopupEnabled(hubConfig.adminInstallPopupEnabled);
    setBonusEnabled(hubConfig.installBonusEnabled);
    setBonusPct(String(hubConfig.installBonusPercentage));
    setBonusRule(hubConfig.installBonusEligibilityRule);
    setBonusTerms(hubConfig.installBonusTerms);
    setWageringTerms(hubConfig.installBonusWageringTerms);
    setStandardCashoutTime(hubConfig.standardCashoutTimeText);
    setBonusCashoutTime(hubConfig.bonusCashoutTimeText);
  }, [hubConfig]);

  const playerSummary = useMemo(() => {
    let active = 0;
    let trashed = 0;
    let pinned = 0;
    let unread = 0;
    for (const c of conversations) {
      if (c.isDeleted) {
        trashed += 1;
      } else {
        active += 1;
        if (c.isPinned) pinned += 1;
        unread += c.unreadByAdmin || 0;
      }
    }
    return { active, trashed, pinned, unread };
  }, [conversations]);

  const filteredCashouts = useMemo(() => {
    if (cashoutFilter === 'all') return cashoutRequests;
    return cashoutRequests.filter((r) => r.status === cashoutFilter);
  }, [cashoutRequests, cashoutFilter]);

  const handleSaveSettings = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (savingConfig) return;
    setSavingConfig(true);
    setConfigFeedback(null);
    try {
      const parsedPct = Number(bonusPct);
      await saveHubPublicConfig(
        {
          playerInstallPopupEnabled: playerPopupEnabled,
          adminInstallPopupEnabled: adminPopupEnabled,
          installBonusEnabled: bonusEnabled,
          installBonusPercentage: Number.isFinite(parsedPct) ? parsedPct : 120,
          installBonusEligibilityRule: bonusRule,
          installBonusTerms: bonusTerms,
          installBonusWageringTerms: wageringTerms,
          standardCashoutTimeText: standardCashoutTime,
          bonusCashoutTimeText: bonusCashoutTime,
        },
        adminEmail,
      );
      setConfigFeedback({
        type: 'success',
        text: 'MILON Hub settings saved and synced live.',
      });
    } catch (err) {
      setConfigFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save hub settings.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleUpdateClaim = async (claim: BonusClaimRecord, status: BonusClaimStatus) => {
    if (!canManageChat || updatingClaimId) return;
    setUpdatingClaimId(claim.playerId);
    setClaimFeedback(null);
    try {
      const note =
        claimNotes[claim.playerId] !== undefined ? claimNotes[claim.playerId] : claim.adminNote;
      await updateBonusClaimStatus(claim.playerId, status, note);
      setClaimFeedback(`Updated ${claim.displayName} bonus status to ${status.toUpperCase()}.`);
    } catch (err) {
      setClaimFeedback(
        err instanceof Error ? err.message : 'Could not update bonus claim status.',
      );
    } finally {
      setUpdatingClaimId(null);
    }
  };

  const getCashoutEdit = (req: CashoutRequestRecord) =>
    cashoutEdits[req.id] || {
      status: req.status,
      isPaid: req.isPaid,
      adminNote: req.adminNote,
    };

  const handleSaveCashoutRow = async (req: CashoutRequestRecord) => {
    if (!canManageChat || updatingCashoutId) return;
    const draft = getCashoutEdit(req);
    setCashoutFeedback(null);
    if (draft.status === 'completed' && !draft.isPaid) {
      setCashoutFeedback({
        type: 'error',
        text: 'Confirm payment (Paid) before marking a cashout request Completed.',
      });
      return;
    }

    setUpdatingCashoutId(req.id);
    try {
      await updateCashoutRequestAdmin({
        request: req,
        status: draft.status,
        isPaid: draft.isPaid,
        adminNote: draft.adminNote,
        adminEmail,
      });
      setCashoutFeedback({
        type: 'success',
        text: `Updated cashout for ${req.displayName} ($${req.amount.toFixed(2)}) -> ${draft.status.toUpperCase()}.`,
      });
    } catch (err) {
      setCashoutFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not update cashout request.',
      });
    } finally {
      setUpdatingCashoutId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Sub-Section Filter Bar */}
      <div className="milon-glass rounded-2xl p-5 border-[#FFD24A]/30 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-[#FFD24A]" />
            <h2 className="font-display text-lg font-bold text-white">
              Hub Settings &amp; Operations
            </h2>
          </div>
          <p className="text-xs text-[#A6A8B8]">
            Manage Player quick actions, PWA Installation popups &amp; analytics, 120% App
            Installation Bonus rules, and Player Cashout approvals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#0B0917] border border-white/10">
          {(
            [
              { id: 'all', label: 'All Sections' },
              { id: 'players', label: 'Players' },
              { id: 'installs', label: 'Installations' },
              { id: 'bonus', label: 'App Bonus' },
              { id: 'cashout', label: `Cashouts (${cashoutRequests.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                section === item.id
                  ? 'milon-btn-gold'
                  : 'text-[#B8B4CC] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {configFeedback && (
        <div
          role="status"
          className={`rounded-xl p-3.5 text-xs flex items-center gap-2 border ${
            configFeedback.type === 'success'
              ? 'bg-[#22C55E]/12 border-[#22C55E]/35 text-[#86EFAC]'
              : 'bg-[#EF4444]/12 border-[#EF4444]/35 text-[#FCA5A5]'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{configFeedback.text}</span>
        </div>
      )}

      {/* 1. PLAYER MANAGEMENT OVERVIEW */}
      {(section === 'all' || section === 'players') && canManageChat && (
        <section className="milon-glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <Users className="w-5 h-5 text-[#FFD24A]" />
              <div>
                <h3 className="font-display text-base font-bold text-white">Player Management</h3>
                <p className="text-xs text-[#A6A8B8]">
                  Overview of active registered players, unread threads, and Trash recovery.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onJumpToChatFilter('all')}
                className="px-3.5 py-2 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
              >
                Open Player List
              </button>
              <button
                type="button"
                onClick={() => onJumpToChatFilter('trash')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EF4444]/15 hover:bg-[#EF4444]/25 border border-[#EF4444]/35 text-xs font-bold text-[#FCA5A5] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Open Trash ({playerSummary.trashed})</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#08090F] border border-white/10 p-3.5">
              <p className="text-[11px] text-[#8C8FA3]">Active Players</p>
              <p className="font-display text-2xl font-extrabold text-white mt-1">
                {playerSummary.active}
              </p>
            </div>
            <div className="rounded-xl bg-[#08090F] border border-white/10 p-3.5">
              <p className="text-[11px] text-[#8C8FA3]">Unread Messages</p>
              <p className="font-display text-2xl font-extrabold text-[#FFD24A] mt-1">
                {playerSummary.unread}
              </p>
            </div>
            <div className="rounded-xl bg-[#08090F] border border-white/10 p-3.5">
              <p className="text-[11px] text-[#8C8FA3]">Pinned Players</p>
              <p className="font-display text-2xl font-extrabold text-[#C084FC] mt-1">
                {playerSummary.pinned}
              </p>
            </div>
            <div className="rounded-xl bg-[#08090F] border border-white/10 p-3.5">
              <p className="text-[11px] text-[#8C8FA3]">In Trash</p>
              <p className="font-display text-2xl font-extrabold text-[#FCA5A5] mt-1">
                {playerSummary.trashed}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 2. INSTALLATION MANAGEMENT */}
      {(section === 'all' || section === 'installs') &&
        (canManagePlatforms || canManageChat) && (
          <section className="milon-glass rounded-2xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <Download className="w-5 h-5 text-[#FFD24A]" />
                <div>
                  <h3 className="font-display text-base font-bold text-white">
                    Installation Management &amp; Device Analytics
                  </h3>
                  <p className="text-xs text-[#A6A8B8]">
                    Control Player &amp; Admin PWA installation popups and track verified installs.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => void handleSaveSettings()}
                className="milon-btn-gold inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {savingConfig ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>Save Settings</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex items-start gap-3 p-4 rounded-xl bg-[#08090F] border border-white/10 cursor-pointer">
                <input
                  type="checkbox"
                  checked={playerPopupEnabled}
                  onChange={(e) => setPlayerPopupEnabled(e.target.checked)}
                  className="mt-0.5 accent-[#FFD24A] w-4 h-4 cursor-pointer"
                />
                <div>
                  <p className="text-xs font-bold text-white">
                    Enable Player Website Installation Popup
                  </p>
                  <p className="text-[11px] text-[#8C8FA3] mt-0.5">
                    Shows &ldquo;Install MILON Gaming Hub&rdquo; prompt &amp; {bonusPct}% bonus
                    highlight on player pages (respects 7-day dismiss and already-installed state).
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-4 rounded-xl bg-[#08090F] border border-white/10 cursor-pointer">
                <input
                  type="checkbox"
                  checked={adminPopupEnabled}
                  onChange={(e) => setAdminPopupEnabled(e.target.checked)}
                  className="mt-0.5 accent-[#FFD24A] w-4 h-4 cursor-pointer"
                />
                <div>
                  <p className="text-xs font-bold text-white">
                    Enable Admin Panel Installation Popup
                  </p>
                  <p className="text-[11px] text-[#8C8FA3] mt-0.5">
                    Shows dedicated Admin Panel install prompt strictly after Admin Sign-In.
                  </p>
                </div>
              </label>
            </div>

            {/* Install Stats Breakdown */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="rounded-xl bg-[#0B0917] border border-[#FFD24A]/25 p-3">
                <p className="text-[11px] text-[#A6A8B8]">Player Installs</p>
                <p className="font-display text-xl font-extrabold text-[#FFD24A] mt-0.5">
                  {installStats.totalPlayerInstalls}
                </p>
              </div>
              <div className="rounded-xl bg-[#0B0917] border border-[#A855F7]/25 p-3">
                <p className="text-[11px] text-[#A6A8B8]">Admin Installs</p>
                <p className="font-display text-xl font-extrabold text-[#E9D5FF] mt-0.5">
                  {installStats.totalAdminInstalls}
                </p>
              </div>
              <div className="rounded-xl bg-[#08090F] border border-white/10 p-3">
                <p className="text-[11px] text-[#8C8FA3] inline-flex items-center gap-1">
                  <Smartphone className="w-3 h-3" /> Android
                </p>
                <p className="font-display text-xl font-bold text-white mt-0.5">
                  {installStats.androidCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#08090F] border border-white/10 p-3">
                <p className="text-[11px] text-[#8C8FA3] inline-flex items-center gap-1">
                  <Smartphone className="w-3 h-3" /> iPhone / iOS
                </p>
                <p className="font-display text-xl font-bold text-white mt-0.5">
                  {installStats.iosCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#08090F] border border-white/10 p-3">
                <p className="text-[11px] text-[#8C8FA3] inline-flex items-center gap-1">
                  <Monitor className="w-3 h-3" /> Windows
                </p>
                <p className="font-display text-xl font-bold text-white mt-0.5">
                  {installStats.windowsCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#08090F] border border-white/10 p-3">
                <p className="text-[11px] text-[#8C8FA3] inline-flex items-center gap-1">
                  <Monitor className="w-3 h-3" /> Mac / Other
                </p>
                <p className="font-display text-xl font-bold text-white mt-0.5">
                  {installStats.macCount + installStats.otherCount}
                </p>
              </div>
            </div>

            {/* Recent Install Events */}
            {installEvents.length > 0 && (
              <div className="rounded-xl bg-[#08090F] border border-white/10 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-white/10 text-xs font-bold text-white">
                  Recent Device Installations ({installEvents.length})
                </div>
                <div className="max-h-56 overflow-y-auto divide-y divide-white/6 milon-scroll">
                  {installEvents.slice(0, 25).map((ev) => (
                    <div
                      key={ev.id}
                      className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            ev.role === 'admin'
                              ? 'bg-[#FFD24A]/15 text-[#FFD24A]'
                              : 'bg-[#A855F7]/15 text-[#E9D5FF]'
                          }`}
                        >
                          {ev.role}
                        </span>
                        <span className="font-semibold text-white">
                          {ev.platform.toUpperCase()} &bull; {ev.browser}
                        </span>
                        {ev.isStandalone && (
                          <span className="px-1.5 py-0.5 rounded bg-[#22C55E]/15 text-[#86EFAC] text-[10px] font-semibold">
                            Standalone App
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-[#8C8FA3]">
                        {ev.updatedAt ? ev.updatedAt.toLocaleString() : 'Recorded'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

      {/* 3. BONUS MANAGEMENT (120% First-Time App Installation Bonus) */}
      {(section === 'all' || section === 'bonus') && (
        <section className="milon-glass rounded-2xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <Gift className="w-5 h-5 text-[#FFD24A]" />
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  App Installation Bonus Management
                </h3>
                <p className="text-xs text-[#A6A8B8]">
                  Configure the {bonusPct}% First-Time App Installation Bonus, eligibility, and
                  claim review.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleSaveSettings()}
              className="milon-btn-gold inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              {savingConfig ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Save Bonus Config</span>
            </button>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <label className="flex items-center gap-3 p-3.5 rounded-xl bg-[#08090F] border border-white/10 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bonusEnabled}
                  onChange={(e) => setBonusEnabled(e.target.checked)}
                  className="accent-[#FFD24A] w-4 h-4 cursor-pointer"
                />
                <span className="text-xs font-bold text-white">Enable Install Bonus</span>
              </label>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#C4C0D8]">
                  Bonus Percentage (%)
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={bonusPct}
                  onChange={(e) => setBonusPct(e.target.value)}
                  className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#FFD24A]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#C4C0D8]">
                  Eligibility Verification
                </label>
                <select
                  value={bonusRule}
                  onChange={(e) => setBonusRule(e.target.value as InstallEligibilityRule)}
                  className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]"
                >
                  <option value="first_time_installed_pwa">
                    Installed Standalone App Only (Recommended)
                  </option>
                  <option value="first_time_any">Allow First-Time Browser or App Claim</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#C4C0D8]">
                  Promotional Terms
                </label>
                <textarea
                  rows={3}
                  maxLength={1200}
                  value={bonusTerms}
                  onChange={(e) => setBonusTerms(e.target.value)}
                  className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#C4C0D8]">
                  Wagering &amp; Fast Cashout Terms
                </label>
                <textarea
                  rows={3}
                  maxLength={1200}
                  value={wageringTerms}
                  onChange={(e) => setWageringTerms(e.target.value)}
                  className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]"
                />
              </div>
            </div>
          </form>

          {/* Claims Review Table */}
          {canManageChat && (
            <div className="space-y-3 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#C4C0D8]">
                  Bonus Claimants ({bonusClaims.length})
                </h4>
                {claimFeedback && (
                  <span className="text-xs text-[#86EFAC]">{claimFeedback}</span>
                )}
              </div>

              {bonusClaims.length === 0 ? (
                <p className="text-xs text-[#8C8FA3] bg-[#08090F] border border-white/10 rounded-xl p-4 text-center">
                  No players have claimed the First-Time App Installation Bonus yet.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-96 overflow-y-auto milon-scroll pr-1">
                  {bonusClaims.map((claim) => {
                    const noteVal =
                      claimNotes[claim.playerId] !== undefined
                        ? claimNotes[claim.playerId]
                        : claim.adminNote;
                    const busy = updatingClaimId === claim.playerId;
                    return (
                      <div
                        key={claim.id}
                        className="rounded-xl bg-[#08090F] border border-white/10 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-white">{claim.displayName}</span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                claim.status === 'credited'
                                  ? 'bg-[#22C55E]/15 text-[#86EFAC]'
                                  : claim.status === 'revoked'
                                    ? 'bg-[#EF4444]/15 text-[#FCA5A5]'
                                    : 'bg-[#FFD24A]/15 text-[#FFD24A]'
                              }`}
                            >
                              {claim.status}
                            </span>
                            <span className="font-mono text-[11px] text-[#FFD24A]">
                              {claim.bonusPercentage}%
                            </span>
                            {claim.isStandalone && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-[#86EFAC]">
                                <ShieldCheck className="w-3 h-3" /> Standalone Verified
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-mono text-[#7C7F94] truncate">
                            {claim.playerId} &bull; {claim.platform.toUpperCase()} / {claim.browser}{' '}
                            &bull;{' '}
                            {claim.claimedAt ? claim.claimedAt.toLocaleString() : 'Just now'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <input
                            type="text"
                            placeholder="Admin note..."
                            value={noteVal}
                            onChange={(e) =>
                              setClaimNotes((prev) => ({
                                ...prev,
                                [claim.playerId]: e.target.value,
                              }))
                            }
                            className="w-44 rounded-lg bg-[#05040A] border border-white/12 px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-[#FFD24A]"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUpdateClaim(claim, 'credited')}
                            className="px-2.5 py-1.5 rounded-lg bg-[#22C55E]/15 hover:bg-[#22C55E]/25 border border-[#22C55E]/35 text-[11px] font-bold text-[#86EFAC] disabled:opacity-40 cursor-pointer"
                          >
                            Mark Credited
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUpdateClaim(claim, 'claimed')}
                            className="px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-[11px] font-semibold text-white disabled:opacity-40 cursor-pointer"
                          >
                            Claimed
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUpdateClaim(claim, 'revoked')}
                            className="px-2.5 py-1.5 rounded-lg bg-[#EF4444]/15 hover:bg-[#EF4444]/25 border border-[#EF4444]/35 text-[11px] font-bold text-[#FCA5A5] disabled:opacity-40 cursor-pointer"
                          >
                            Revoke
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* 4. CASHOUT MANAGEMENT */}
      {(section === 'all' || section === 'cashout') && (
        <section className="milon-glass rounded-2xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <Wallet className="w-5 h-5 text-[#FFD24A]" />
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Cashout Management &amp; Timeframes
                </h3>
                <p className="text-xs text-[#A6A8B8]">
                  1–2h priority cashout applies exclusively to verified first-time app bonus
                  claimants. Never mark an unpaid request Completed.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleSaveSettings()}
              className="milon-btn-gold inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              {savingConfig ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Save Cashout Config</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-[#86EFAC]">
                Exclusive Bonus Claimant Cashout Timeframe
              </label>
              <input
                type="text"
                maxLength={80}
                value={bonusCashoutTime}
                onChange={(e) => setBonusCashoutTime(e.target.value)}
                className="w-full rounded-xl bg-[#07080D] border border-[#22C55E]/30 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-[#22C55E]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-[#C4C0D8]">
                Standard Regular Player Cashout Timeframe
              </label>
              <input
                type="text"
                maxLength={80}
                value={standardCashoutTime}
                onChange={(e) => setStandardCashoutTime(e.target.value)}
                className="w-full rounded-xl bg-[#07080D] border border-white/12 px-3.5 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]"
              />
            </div>
          </div>

          {canManageChat && (
            <div className="space-y-3 pt-2 border-t border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#0B0917] border border-white/10">
                  {(
                    ['all', 'pending', 'processing', 'approved', 'completed', 'rejected'] as const
                  ).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setCashoutFilter(f)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase cursor-pointer ${
                        cashoutFilter === f
                          ? 'bg-[#FFD24A] text-[#05040A]'
                          : 'text-[#A6A8B8] hover:text-white'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>

                {cashoutFeedback && (
                  <p
                    className={`text-xs ${
                      cashoutFeedback.type === 'success' ? 'text-[#86EFAC]' : 'text-[#FCA5A5]'
                    }`}
                  >
                    {cashoutFeedback.text}
                  </p>
                )}
              </div>

              {filteredCashouts.length === 0 ? (
                <p className="text-xs text-[#8C8FA3] bg-[#08090F] border border-white/10 rounded-xl p-5 text-center">
                  No cashout requests match this filter.
                </p>
              ) : (
                <div className="space-y-3 max-h-[520px] overflow-y-auto milon-scroll pr-1">
                  {filteredCashouts.map((req) => {
                    const draft = getCashoutEdit(req);
                    const busy = updatingCashoutId === req.id;
                    return (
                      <div
                        key={req.id}
                        className="rounded-xl bg-[#08090F] border border-white/12 p-4 space-y-3 text-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display text-sm font-extrabold text-white">
                                ${req.amount.toFixed(2)}
                              </span>
                              <span className="text-[#C4C0D8] font-semibold">
                                {req.displayName}
                              </span>
                              {req.qualifiesForFastBonusCashout ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#22C55E]/15 border border-[#22C55E]/35 text-[10px] font-bold text-[#86EFAC]">
                                  <Clock className="w-3 h-3" />
                                  <span>{req.estimatedProcessingText} Bonus Priority</span>
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-white/8 border border-white/12 text-[10px] font-semibold text-[#C4C0D8]">
                                  Standard ({req.estimatedProcessingText})
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-mono text-[#8C8FA3]">
                              {req.platformName} &bull; {req.payoutMethod}: {req.accountHandle}{' '}
                              &bull; {req.playerId}
                            </p>
                          </div>

                          <span className="text-[11px] font-mono text-[#7C7F94]">
                            {req.createdAt ? req.createdAt.toLocaleString() : 'Just now'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-white/8">
                          <select
                            value={draft.status}
                            onChange={(e) => {
                              const nextStatus = e.target.value as CashoutStatus;
                              setCashoutEdits((prev) => ({
                                ...prev,
                                [req.id]: { ...draft, status: nextStatus },
                              }));
                            }}
                            className="rounded-lg bg-[#05040A] border border-white/15 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#FFD24A]"
                          >
                            <option value="pending">Pending</option>
                            <option value="processing">Processing</option>
                            <option value="approved">Approved</option>
                            <option value="rejected">Rejected</option>
                            <option value="completed" disabled={!draft.isPaid}>
                              Completed {draft.isPaid ? '' : '(Requires Paid)'}
                            </option>
                          </select>

                          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-[#E4E1F2] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.isPaid}
                              onChange={(e) =>
                                setCashoutEdits((prev) => ({
                                  ...prev,
                                  [req.id]: { ...draft, isPaid: e.target.checked },
                                }))
                              }
                              className="accent-[#22C55E] cursor-pointer"
                            />
                            <span>Payment Confirmed (Paid)</span>
                          </label>

                          <input
                            type="text"
                            placeholder="Admin note / transaction ref..."
                            value={draft.adminNote}
                            onChange={(e) =>
                              setCashoutEdits((prev) => ({
                                ...prev,
                                [req.id]: { ...draft, adminNote: e.target.value },
                              }))
                            }
                            className="flex-1 min-w-[180px] rounded-lg bg-[#05040A] border border-white/15 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#FFD24A]"
                          />

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSaveCashoutRow(req)}
                            className="milon-btn-gold inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-extrabold disabled:opacity-45 cursor-pointer"
                          >
                            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>Update</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
