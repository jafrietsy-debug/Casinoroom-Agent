import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Gift,
  History,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import type {
  BonusClaimRecord,
  CashoutRequestRecord,
  CashoutStatus,
  HubPublicConfig,
  PlatformItem,
} from '../types';
import {
  claimFirstTimeInstallBonus,
  fetchPlayerBenefitsSummary,
  submitPlayerCashoutRequest,
} from '../services/hubFeaturesService';
import { isStandaloneMode } from '../services/pwaService';

interface PlayerBenefitsDrawerProps {
  isOpen: boolean;
  initialTab?: 'bonus' | 'cashout';
  onClose: () => void;
  playerId: string | null;
  displayName?: string;
  config: HubPublicConfig;
  platforms: PlatformItem[];
  onEnsurePlayerId: () => string;
  onOpenInstallPopup: () => void;
}

const PAYOUT_METHODS = ['Cash App', 'Chime', 'PayPal', 'Venmo', 'Zelle', 'Crypto (USDT / BTC)'];

function statusBadgeStyle(status: CashoutStatus): { label: string; className: string } {
  switch (status) {
    case 'processing':
      return {
        label: 'Processing',
        className: 'bg-[#38BDF8]/15 text-[#7DD3FC] border-[#38BDF8]/35',
      };
    case 'approved':
      return {
        label: 'Approved',
        className: 'bg-[#A855F7]/15 text-[#E9D5FF] border-[#A855F7]/35',
      };
    case 'rejected':
      return {
        label: 'Rejected',
        className: 'bg-[#EF4444]/15 text-[#FCA5A5] border-[#EF4444]/35',
      };
    case 'completed':
      return {
        label: 'Completed',
        className: 'bg-[#22C55E]/15 text-[#86EFAC] border-[#22C55E]/35',
      };
    default:
      return {
        label: 'Pending',
        className: 'bg-[#F59E0B]/15 text-[#FDE68A] border-[#F59E0B]/35',
      };
  }
}

export function PlayerBenefitsDrawer({
  isOpen,
  initialTab = 'bonus',
  onClose,
  playerId,
  displayName,
  config,
  platforms,
  onEnsurePlayerId,
  onOpenInstallPopup,
}: PlayerBenefitsDrawerProps) {
  const [tab, setTab] = useState<'bonus' | 'cashout'>(initialTab);
  const [loading, setLoading] = useState(false);
  const [bonusClaim, setBonusClaim] = useState<BonusClaimRecord | null>(null);
  const [requests, setRequests] = useState<CashoutRequestRecord[]>([]);
  const [qualifiesFastCashout, setQualifiesFastCashout] = useState(false);
  const [liveConfig, setLiveConfig] = useState<HubPublicConfig>(config);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<string[]>([]);

  // Bonus claim action state
  const [claimingBonus, setClaimingBonus] = useState(false);
  const [bonusFeedback, setBonusFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Cashout request form state
  const [amount, setAmount] = useState('');
  const [platformName, setPlatformName] = useState(() => platforms[0]?.name || 'Ultra Panda');
  const [payoutMethod, setPayoutMethod] = useState(PAYOUT_METHODS[0]);
  const [accountHandle, setAccountHandle] = useState('');
  const [submittingCashout, setSubmittingCashout] = useState(false);
  const [cashoutFeedback, setCashoutFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const standalone = isStandaloneMode();

  useEffect(() => {
    setLiveConfig(config);
  }, [config]);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!platformName && platforms.length > 0) {
      setPlatformName(platforms[0].name);
    }
  }, [platforms, platformName]);

  const loadSummary = useCallback(async (targetPlayerId: string) => {
    setLoading(true);
    try {
      const summary = await fetchPlayerBenefitsSummary(targetPlayerId);
      if (summary.ok) {
        setBonusClaim(summary.bonusClaim);
        setRequests(summary.requests);
        setQualifiesFastCashout(summary.qualifiesForFastBonusCashout);
        setLiveConfig(summary.config);
      }
    } catch {
      // Non-fatal; keep existing local state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !playerId) return;
    void loadSummary(playerId);
  }, [isOpen, playerId, loadSummary]);

  if (!isOpen) return null;

  const activeBonusClaimed = Boolean(bonusClaim && bonusClaim.status !== 'revoked');
  const needsStandaloneInstall =
    liveConfig.installBonusEligibilityRule === 'first_time_installed_pwa' && !standalone;

  const handleClaimBonus = async () => {
    if (claimingBonus) return;
    setBonusFeedback(null);
    const activeId = playerId || onEnsurePlayerId();
    setClaimingBonus(true);
    try {
      const res = await claimFirstTimeInstallBonus({
        playerId: activeId,
        displayName,
      });
      if (res.claim) {
        setBonusClaim(res.claim);
        setQualifiesFastCashout(res.claim.status !== 'revoked');
      }
      if (res.ok) {
        setBonusFeedback({
          type: 'success',
          text: `${liveConfig.installBonusPercentage}% First-Time App Installation Bonus claimed! Exclusive ${liveConfig.bonusCashoutTimeText} priority bonus cashout unlocked.`,
        });
        await loadSummary(activeId);
      } else {
        setBonusFeedback({
          type: 'error',
          text: res.error || 'Could not claim installation bonus right now.',
        });
      }
    } catch (err) {
      setBonusFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to claim installation bonus.',
      });
    } finally {
      setClaimingBonus(false);
    }
  };

  const handleSubmitCashout = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingCashout) return;
    setCashoutFeedback(null);

    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setCashoutFeedback({ type: 'error', text: 'Please enter a valid cashout amount.' });
      return;
    }
    if (!accountHandle.trim()) {
      setCashoutFeedback({
        type: 'error',
        text: 'Please enter your payout tag, phone/email, or wallet address.',
      });
      return;
    }

    const activeId = playerId || onEnsurePlayerId();
    setSubmittingCashout(true);
    try {
      const res = await submitPlayerCashoutRequest({
        playerId: activeId,
        displayName,
        amount: parsedAmount,
        platformName: platformName.trim() || 'MILON Gaming Hub',
        payoutMethod,
        accountHandle: accountHandle.trim(),
      });
      if (res.ok && res.request) {
        setAmount('');
        setAccountHandle('');
        setRequests((prev) => [res.request!, ...prev]);
        setCashoutFeedback({
          type: 'success',
          text: `Cashout request #${res.request.id.slice(-6).toUpperCase()} submitted (${res.request.estimatedProcessingText}).`,
        });
        await loadSummary(activeId);
      } else {
        setCashoutFeedback({
          type: 'error',
          text: res.error || 'Failed to submit cashout request.',
        });
      }
    } catch (err) {
      setCashoutFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to submit cashout request.',
      });
    } finally {
      setSubmittingCashout(false);
    }
  };

  const toggleHistory = (id: string) => {
    setExpandedHistoryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-benefits-title"
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="milon-glass w-full sm:max-w-lg max-h-[92dvh] sm:rounded-2xl rounded-t-2xl border-[#FFD24A]/40 shadow-[0_24px_80px_rgba(0,0,0,0.92)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#18102D] via-[#0E0B1A] to-[#231808] border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#FFD24A]/15 border border-[#FFD24A]/40 flex items-center justify-center text-[#FFD24A] shrink-0">
              {tab === 'bonus' ? <Gift className="w-5 h-5" /> : <Wallet className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h2
                id="player-benefits-title"
                className="font-display text-base font-extrabold milon-gold-gradient truncate"
              >
                App Bonus &amp; Cashout Center
              </h2>
              <p className="text-[11px] text-[#A6A8B8] truncate">
                {standalone ? 'Installed App Verified' : 'Web Browser Session'}
                {playerId ? ` • ${playerId.slice(0, 12)}…` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {playerId && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadSummary(playerId)}
                aria-label="Refresh status"
                title="Refresh status"
                className="p-2 rounded-lg text-[#A6A8B8] hover:text-white hover:bg-white/10 disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Bonus and Cashout Center"
              className="p-2 rounded-lg text-[#A6A8B8] hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="px-5 py-2.5 bg-[#0A0814] border-b border-white/10 grid grid-cols-2 gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('bonus')}
            className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              tab === 'bonus'
                ? 'milon-btn-gold'
                : 'bg-white/5 hover:bg-white/10 text-[#C4C0D8]'
            }`}
          >
            <Gift className="w-3.5 h-3.5" />
            <span>{liveConfig.installBonusPercentage}% App Bonus</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('cashout')}
            className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              tab === 'cashout'
                ? 'milon-btn-gold'
                : 'bg-white/5 hover:bg-white/10 text-[#C4C0D8]'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>Cashout ({requests.length})</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4 milon-scroll bg-[#07060D]">
          {tab === 'bonus' ? (
            <div className="space-y-4">
              <div className="rounded-2xl bg-gradient-to-br from-[#FFD24A]/14 via-[#151026] to-[#EC4899]/10 border border-[#FFD24A]/35 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-[#FFD24A]">
                    {liveConfig.installBonusPercentage}% FIRST-TIME APP INSTALLATION BONUS
                  </span>
                  {bonusClaim ? (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                        bonusClaim.status === 'revoked'
                          ? 'bg-[#EF4444]/15 text-[#FCA5A5] border-[#EF4444]/35'
                          : bonusClaim.status === 'credited'
                            ? 'bg-[#22C55E]/15 text-[#86EFAC] border-[#22C55E]/35'
                            : 'bg-[#FFD24A]/15 text-[#FFD24A] border-[#FFD24A]/35'
                      }`}
                    >
                      {bonusClaim.status}
                    </span>
                  ) : !liveConfig.installBonusEnabled ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white/10 text-[#A6A8B8]">
                      Paused
                    </span>
                  ) : null}
                </div>

                <p className="text-xs text-[#E4E1F2] leading-relaxed">
                  {liveConfig.installBonusTerms}
                </p>

                <div className="rounded-xl bg-black/35 border border-white/10 p-3 text-[11px] text-[#C4C0D8] space-y-1">
                  <p className="font-semibold text-white">Wagering &amp; Priority Cashout Terms</p>
                  <p className="leading-relaxed">{liveConfig.installBonusWageringTerms}</p>
                </div>
              </div>

              {bonusFeedback && (
                <div
                  className={`rounded-xl p-3 text-xs flex items-start gap-2 border ${
                    bonusFeedback.type === 'success'
                      ? 'bg-[#22C55E]/12 border-[#22C55E]/35 text-[#86EFAC]'
                      : 'bg-[#EF4444]/12 border-[#EF4444]/35 text-[#FCA5A5]'
                  }`}
                >
                  {bonusFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{bonusFeedback.text}</span>
                </div>
              )}

              {bonusClaim ? (
                <div className="rounded-xl bg-[#0E0B1A] border border-white/12 p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[#4ADE80]" />
                      <span>
                        {bonusClaim.status === 'credited'
                          ? 'Bonus Credited'
                          : bonusClaim.status === 'revoked'
                            ? 'Bonus Claim Revoked'
                            : 'One-Time Bonus Claimed'}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-[#A6A8B8]">
                      {bonusClaim.claimedAt
                        ? bonusClaim.claimedAt.toLocaleDateString()
                        : 'Verified'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#B8B4CC]">
                    Device: {bonusClaim.platform.toUpperCase()} / {bonusClaim.browser}
                    {bonusClaim.isStandalone ? ' (Installed App)' : ''}
                  </p>
                  {bonusClaim.status !== 'revoked' && (
                    <p className="text-[11px] text-[#86EFAC] inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Exclusive <strong>{liveConfig.bonusCashoutTimeText}</strong> priority
                        bonus cashout benefit is active for your account.
                      </span>
                    </p>
                  )}
                  {bonusClaim.adminNote && (
                    <p className="text-[11px] text-[#FDE68A] bg-black/35 border border-white/10 rounded-lg px-2.5 py-1.5">
                      Admin note: {bonusClaim.adminNote}
                    </p>
                  )}
                </div>
              ) : !liveConfig.installBonusEnabled ? (
                <div className="rounded-xl bg-white/5 border border-white/10 p-4 text-xs text-[#B8B4CC]">
                  The First-Time App Installation Bonus is currently unavailable. Check back later or
                  ask Live Support.
                </div>
              ) : needsStandaloneInstall ? (
                <div className="rounded-xl bg-[#110D22] border border-[#A855F7]/35 p-4 space-y-3">
                  <p className="text-xs text-[#E9D5FF] leading-relaxed">
                    To claim your <strong>{liveConfig.installBonusPercentage}%</strong> bonus and
                    unlock <strong>{liveConfig.bonusCashoutTimeText}</strong> fast cashout, install{' '}
                    <strong>MILON Gaming Hub</strong> and open this page from the installed app icon.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenInstallPopup();
                    }}
                    className="milon-btn-gold w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-extrabold cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Open Installation Guide</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={claimingBonus}
                  onClick={() => void handleClaimBonus()}
                  className="milon-btn-gold w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-extrabold disabled:opacity-50 cursor-pointer"
                >
                  {claimingBonus ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Gift className="w-4 h-4" />
                  )}
                  <span>
                    Claim {liveConfig.installBonusPercentage}% First-Time Installation Bonus
                  </span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Cashout Processing Tier Banner: Fast 1–2h shown ONLY for verified bonus claimants */}
              {activeBonusClaimed && qualifiesFastCashout ? (
                <div className="rounded-xl bg-[#22C55E]/12 border border-[#22C55E]/35 p-3.5 flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-[#86EFAC]">
                      Priority App Bonus Cashout Active: {liveConfig.bonusCashoutTimeText}
                    </p>
                    <p className="text-[11px] text-[#C4F2D3]">
                      Because your {liveConfig.installBonusPercentage}% first-time app installation
                      bonus is verified, your cashouts qualify for fast{' '}
                      {liveConfig.bonusCashoutTimeText} processing.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-[#0E0B1A] border border-white/12 p-3.5 flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-[#FFD24A] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-white">
                      Standard Cashout Processing: {liveConfig.standardCashoutTimeText}
                    </p>
                    <p className="text-[11px] text-[#A6A8B8]">
                      Submit your payout request below and track real-time status updates here.
                    </p>
                  </div>
                </div>
              )}

              {/* New Cashout Request Form */}
              <form
                onSubmit={handleSubmitCashout}
                className="rounded-2xl bg-[#0D0A19] border border-white/10 p-4 space-y-3"
              >
                <h3 className="font-display text-sm font-bold text-white">
                  Request a Cashout
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-[#C4C0D8]">
                      Amount (USD)
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      required
                      placeholder="100"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="w-full rounded-xl bg-[#05040A] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-[#C4C0D8]">
                      Gaming Platform
                    </label>
                    <select
                      value={platformName}
                      onChange={(e) => setPlatformName(e.target.value)}
                      className="w-full rounded-xl bg-[#05040A] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]"
                    >
                      {platforms.map((p) => (
                        <option key={p.id} value={p.name}>
                          {p.name}
                        </option>
                      ))}
                      <option value="Other MILON Platform">Other MILON Platform</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-[#C4C0D8]">
                      Payout Method
                    </label>
                    <select
                      value={payoutMethod}
                      onChange={(e) => setPayoutMethod(e.target.value)}
                      className="w-full rounded-xl bg-[#05040A] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]"
                    >
                      {PAYOUT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-[#C4C0D8]">
                      Payout Tag / Handle
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      placeholder="$YourTag, email, or wallet"
                      value={accountHandle}
                      onChange={(e) => setAccountHandle(e.target.value)}
                      className="w-full rounded-xl bg-[#05040A] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFD24A]"
                    />
                  </div>
                </div>

                {cashoutFeedback && (
                  <p
                    className={`text-xs rounded-xl px-3 py-2 border ${
                      cashoutFeedback.type === 'success'
                        ? 'bg-[#22C55E]/12 border-[#22C55E]/35 text-[#86EFAC]'
                        : 'bg-[#EF4444]/12 border-[#EF4444]/35 text-[#FCA5A5]'
                    }`}
                  >
                    {cashoutFeedback.text}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submittingCashout}
                  className="milon-btn-gold w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-extrabold disabled:opacity-50 cursor-pointer"
                >
                  {submittingCashout ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Wallet className="w-4 h-4" />
                  )}
                  <span>Submit Cashout Request</span>
                </button>
              </form>

              {/* Cashout Requests History */}
              <div className="space-y-2.5">
                <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[#A6A8B8] inline-flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#FFD24A]" />
                  <span>Your Cashout Requests</span>
                </h3>

                {loading && requests.length === 0 ? (
                  <div className="py-6 flex justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-[#FFD24A]" />
                  </div>
                ) : requests.length === 0 ? (
                  <div className="rounded-xl bg-[#0B0917] border border-white/10 p-4 text-xs text-[#9B9EB2] text-center">
                    No cashout requests submitted yet.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {requests.map((req) => {
                      const badge = statusBadgeStyle(req.status);
                      const isExpanded = expandedHistoryIds.includes(req.id);
                      return (
                        <div
                          key={req.id}
                          className="rounded-xl bg-[#0B0917] border border-white/12 p-3.5 space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-bold text-white text-sm">
                                ${req.amount.toFixed(2)}{' '}
                                <span className="text-xs font-normal text-[#A6A8B8]">
                                  &bull; {req.platformName}
                                </span>
                              </p>
                              <p className="text-[11px] text-[#A6A8B8] font-mono">
                                {req.payoutMethod}: {req.accountHandle}
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase shrink-0 ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9B9EB2]">
                            <span>Est. Time: {req.estimatedProcessingText}</span>
                            <span
                              className={
                                req.isPaid
                                  ? 'text-[#86EFAC] font-semibold'
                                  : 'text-[#FDE68A]'
                              }
                            >
                              {req.isPaid ? 'Payment Confirmed' : 'Awaiting Payment'}
                            </span>
                          </div>

                          {req.adminNote && (
                            <p className="text-[11px] text-[#EAE6F7] bg-black/35 border border-white/10 rounded-lg px-2.5 py-1.5">
                              Note: {req.adminNote}
                            </p>
                          )}

                          {req.statusHistory.length > 0 && (
                            <div className="pt-1 border-t border-white/8">
                              <button
                                type="button"
                                onClick={() => toggleHistory(req.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FFD24A] hover:underline cursor-pointer"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {isExpanded
                                    ? 'Hide Status History'
                                    : `View Status History (${req.statusHistory.length})`}
                                </span>
                              </button>

                              {isExpanded && (
                                <ul className="mt-2 space-y-1.5 pl-2 border-l border-[#FFD24A]/30">
                                  {req.statusHistory.map((h, idx) => (
                                    <li key={`${req.id}-h-${idx}`} className="text-[11px]">
                                      <span className="font-semibold text-white uppercase">
                                        {h.status}
                                      </span>{' '}
                                      <span className="text-[#8C8FA3]">
                                        {h.timestamp
                                          ? new Date(h.timestamp).toLocaleString()
                                          : ''}
                                      </span>
                                      {h.note && (
                                        <p className="text-[#B8B4CC]">{h.note}</p>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
