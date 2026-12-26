import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Crown,
  ExternalLink,
  MessageSquare,
} from 'lucide-react';
import { PlatformItem } from '../types';
import { PlatformCrest } from './BrandAssets';
import { launchExternalUrl, sanitizeExternalUrl } from '../services/platformService';

interface PlatformCardProps {
  platform: PlatformItem;
  onOpenChat: (platformName: string) => void;
}

const ACCENT_STYLES: Record<
  PlatformItem['accentColor'],
  { border: string; glow: string; titleAccent: string }
> = {
  gold: {
    border: 'border-[#FFD24A]/35 hover:border-[#FFD24A]',
    glow: 'hover:shadow-[0_18px_46px_rgba(255,210,74,0.22)]',
    titleAccent: 'text-[#FFE27A]',
  },
  purple: {
    border: 'border-[#A855F7]/35 hover:border-[#C084FC]',
    glow: 'hover:shadow-[0_18px_46px_rgba(168,85,247,0.26)]',
    titleAccent: 'text-[#E9D5FF]',
  },
  blue: {
    border: 'border-[#3B82F6]/35 hover:border-[#60A5FA]',
    glow: 'hover:shadow-[0_18px_46px_rgba(59,130,246,0.26)]',
    titleAccent: 'text-[#BFDBFE]',
  },
  pink: {
    border: 'border-[#EC4899]/35 hover:border-[#F472B6]',
    glow: 'hover:shadow-[0_18px_46px_rgba(236,72,153,0.26)]',
    titleAccent: 'text-[#FBCFE8]',
  },
  crimson: {
    border: 'border-[#EF4444]/35 hover:border-[#F87171]',
    glow: 'hover:shadow-[0_18px_46px_rgba(239,68,68,0.24)]',
    titleAccent: 'text-[#FECACA]',
  },
  emerald: {
    border: 'border-[#10B981]/35 hover:border-[#34D399]',
    glow: 'hover:shadow-[0_18px_46px_rgba(16,185,129,0.24)]',
    titleAccent: 'text-[#A7F3D0]',
  },
};

function AvailabilityLabel({ status }: { status: PlatformItem['availability'] }) {
  switch (status) {
    case 'online':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#22C55E] whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Online</span>
        </span>
      );
    case 'vip_only':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FFD24A] whitespace-nowrap">
          <Crown className="w-3.5 h-3.5 shrink-0" />
          <span>VIP Access</span>
        </span>
      );
    case 'maintenance':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F59E0B] whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>Maintenance</span>
        </span>
      );
    case 'coming_soon':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#60A5FA] whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>Coming Soon</span>
        </span>
      );
  }
}

export function PlatformCard({ platform, onOpenChat }: PlatformCardProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [linkChoiceOpen, setLinkChoiceOpen] = useState(false);

  const safeWebUrl = sanitizeExternalUrl(platform.webUrl);
  const safeDownloadUrl = sanitizeExternalUrl(platform.downloadUrl);
  const accent = ACCENT_STYLES[platform.accentColor] || ACCENT_STYLES.gold;

  const handleExternalLaunch = () => {
    setNotice(null);
    if (safeWebUrl && safeDownloadUrl && safeWebUrl !== safeDownloadUrl) {
      setLinkChoiceOpen((prev) => !prev);
      return;
    }
    const targetUrl = safeWebUrl || safeDownloadUrl;
    if (!targetUrl || !launchExternalUrl(targetUrl)) {
      setNotice('Official link pending admin setup. Tap Live Chat for current access.');
      return;
    }
  };

  return (
    <article
      className={`group milon-glass milon-card-3d rounded-2xl p-2.5 sm:p-5 flex flex-col justify-between gap-2.5 sm:gap-4 border ${accent.border} ${accent.glow}`}
    >
      <div className="space-y-2 sm:space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-0.5 sm:gap-2">
          <h3 className={`font-display text-xs sm:text-lg font-bold tracking-tight truncate ${accent.titleAccent}`}>
            {platform.name}
          </h3>
          <AvailabilityLabel status={platform.availability} />
        </div>

        <PlatformCrest
          logoKey={platform.logoKey}
          logoUrl={platform.logoUrl}
          name={platform.name}
          accentColor={platform.accentColor}
        />

        <p className="text-[11px] sm:text-sm text-[#B8B4CC] leading-snug sm:leading-relaxed line-clamp-2">
          {platform.description}
        </p>
      </div>

      <div className="space-y-2 sm:space-y-2.5 pt-2 border-t border-white/10">
        {linkChoiceOpen && safeWebUrl && safeDownloadUrl && (
          <div className="flex items-center justify-between gap-1.5 sm:gap-2 p-1.5 sm:p-2 rounded-xl bg-[#070510] border border-[#FFD24A]/35 text-[11px] sm:text-xs">
            <a
              href={safeWebUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setLinkChoiceOpen(false)}
              className="flex-1 text-center py-1.5 px-1.5 sm:px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold transition-colors whitespace-nowrap"
            >
              Web Portal
            </a>
            <a
              href={safeDownloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setLinkChoiceOpen(false)}
              className="flex-1 text-center py-1.5 px-1.5 sm:px-2 rounded-lg bg-[#FFD24A]/20 hover:bg-[#FFD24A]/30 text-[#FFD24A] font-semibold transition-colors whitespace-nowrap"
            >
              Download
            </a>
          </div>
        )}

        {notice && (
          <p className="text-[11px] sm:text-xs text-[#FFD24A] leading-snug">{notice}</p>
        )}

        {/* Strictly TWO glowing buttons under each game logo */}
        <div className="relative z-10 flex flex-col gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={handleExternalLaunch}
            className="milon-btn-gold w-full min-h-[40px] sm:min-h-[42px] inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-extrabold whitespace-nowrap cursor-pointer select-none touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ExternalLink className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
            <span>Web / Download</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenChat(platform.name)}
            className="milon-btn-neon w-full min-h-[40px] sm:min-h-[42px] inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold whitespace-nowrap cursor-pointer select-none touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD24A]"
          >
            <MessageSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
            <span>Live Chat</span>
          </button>
        </div>
      </div>
    </article>
  );
}
