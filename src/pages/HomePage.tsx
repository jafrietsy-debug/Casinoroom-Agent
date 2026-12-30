import { CSSProperties, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  Crown,
  ExternalLink,
  Gamepad2,
  Headset,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { PageView, PlatformItem } from '../types';
import type { SocialLinksConfig } from '../config/socialLinks';
import {
  MILON_DESKTOP_HERO_BANNER,
  MILON_GOLDEN_LOGO,
  MILON_MOBILE_HERO_BANNER,
  MilonMascotAvatar,
  PLATFORM_SPLASH_BY_KEY,
  resolveBrandAssetUrl,
} from '../components/BrandAssets';
import { PlatformCard } from '../components/PlatformCard';
import { HomepageSocialSection } from '../components/SocialBrandLinks';
import { resolveAttachmentDataUrl } from '../services/attachmentService';
import { launchExternalUrl, sanitizeExternalUrl } from '../services/platformService';

interface HomePageProps {
  platforms: PlatformItem[];
  socialLinks?: Partial<SocialLinksConfig>;
  onNavigate: (page: PageView) => void;
  onOpenChat: (platformContext?: string) => void;
  onContactAction?: (linkId: string) => void;
}

const RULE_HIGHLIGHTS = [
  'General Platform Rules',
  'Communication Guidelines',
  'Fair Usage Policy',
  'Account & Security Responsibilities',
  'External Game Disclaimer',
  'File Sharing & Chat Rules',
  'Responsible Gaming Information',
];

const AMBIENT_PARTICLES = [
  { top: '6%', left: '8%', size: 'w-1 h-1', color: 'bg-[#FFD24A]', duration: '9s', delay: '0s' },
  { top: '11%', left: '78%', size: 'w-1.5 h-1.5', color: 'bg-[#A855F7]', duration: '11s', delay: '1.2s' },
  { top: '18%', left: '92%', size: 'w-1 h-1', color: 'bg-[#60A5FA]', duration: '8.5s', delay: '2.4s' },
  { top: '24%', left: '22%', size: 'w-1 h-1', color: 'bg-[#A855F7]', duration: '10.5s', delay: '0.8s' },
  { top: '31%', left: '64%', size: 'w-1 h-1', color: 'bg-[#FFD24A]', duration: '9.5s', delay: '3.1s' },
  { top: '39%', left: '12%', size: 'w-1.5 h-1.5', color: 'bg-[#60A5FA]', duration: '12s', delay: '1.7s' },
  { top: '46%', left: '87%', size: 'w-1 h-1', color: 'bg-[#FFD24A]', duration: '8.8s', delay: '0.4s' },
  { top: '53%', left: '42%', size: 'w-1 h-1', color: 'bg-[#A855F7]', duration: '10.2s', delay: '2.9s' },
  { top: '61%', left: '7%', size: 'w-1 h-1', color: 'bg-[#FFD24A]', duration: '9.2s', delay: '1.5s' },
  { top: '68%', left: '73%', size: 'w-1.5 h-1.5', color: 'bg-[#60A5FA]', duration: '11.5s', delay: '0.6s' },
  { top: '76%', left: '34%', size: 'w-1 h-1', color: 'bg-[#A855F7]', duration: '9.8s', delay: '2.1s' },
  { top: '83%', left: '90%', size: 'w-1 h-1', color: 'bg-[#FFD24A]', duration: '10.8s', delay: '1.1s' },
  { top: '89%', left: '18%', size: 'w-1 h-1', color: 'bg-[#60A5FA]', duration: '8.9s', delay: '3.4s' },
  { top: '94%', left: '56%', size: 'w-1.5 h-1.5', color: 'bg-[#A855F7]', duration: '11.2s', delay: '0.9s' },
];

const ACCENT_BORDER_MAP: Record<PlatformItem['accentColor'], string> = {
  gold: 'border-[#FFD24A]/45 hover:border-[#FFD24A]',
  purple: 'border-[#A855F7]/45 hover:border-[#A855F7]',
  blue: 'border-[#3B82F6]/45 hover:border-[#3B82F6]',
  pink: 'border-[#EC4899]/45 hover:border-[#EC4899]',
  crimson: 'border-[#F87171]/45 hover:border-[#F87171]',
  emerald: 'border-[#34D399]/45 hover:border-[#34D399]',
};

function getLocalDayKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickDailyPopularPlatforms(
  platforms: PlatformItem[],
  dayKey: string,
  count = 4,
): PlatformItem[] {
  if (platforms.length <= count) return platforms;
  const sorted = [...platforms].sort((a, b) => a.id.localeCompare(b.id));
  const rng = createSeededRng(hashSeed(`milon-popular-${dayKey}`));
  for (let i = sorted.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
  }
  return sorted.slice(0, count);
}

function PopularGameCard({
  platform,
  onOpenChat,
}: {
  platform: PlatformItem;
  onOpenChat: (platformName: string) => void;
}) {
  const splash =
    PLATFORM_SPLASH_BY_KEY[platform.id] || PLATFORM_SPLASH_BY_KEY[platform.logoKey];
  const rawImage = resolveBrandAssetUrl(splash?.image || platform.logoUrl);
  const [resolvedImg, setResolvedImg] = useState<string | null>(
    rawImage && !rawImage.startsWith('att_') ? rawImage : null,
  );
  const [linkChoiceOpen, setLinkChoiceOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!rawImage) {
      setResolvedImg(null);
      return;
    }
    if (!rawImage.startsWith('att_')) {
      setResolvedImg(rawImage);
      return;
    }
    let active = true;
    resolveAttachmentDataUrl(rawImage, '').then((url) => {
      if (active) setResolvedImg(url);
    });
    return () => {
      active = false;
    };
  }, [rawImage]);

  const safeWebUrl = sanitizeExternalUrl(platform.webUrl);
  const safeDownloadUrl = sanitizeExternalUrl(platform.downloadUrl);
  const borderClass =
    splash?.accent || ACCENT_BORDER_MAP[platform.accentColor] || ACCENT_BORDER_MAP.gold;

  const handleLaunch = () => {
    setNotice(null);
    if (safeWebUrl && safeDownloadUrl && safeWebUrl !== safeDownloadUrl) {
      setLinkChoiceOpen((prev) => !prev);
      return;
    }
    const target = safeWebUrl || safeDownloadUrl;
    if (!target || !launchExternalUrl(target)) {
      setNotice('Link pending admin setup.');
    }
  };

  return (
    <div
      className={`group rounded-2xl bg-[#07060D] border ${borderClass} p-2 sm:p-2.5 flex flex-col justify-between gap-2 sm:gap-2.5 transition-all duration-200 hover:-translate-y-1`}
    >
      <div>
        <div className="aspect-[4/3] w-full flex items-center justify-center overflow-hidden rounded-xl bg-[#05040A]">
          {resolvedImg ? (
            <img
              src={resolvedImg}
              alt={platform.name}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-200"
            />
          ) : (
            <Sparkles className="w-6 h-6 text-[#FFD24A]" />
          )}
        </div>
        <p className="mt-2 font-display text-xs sm:text-sm font-bold text-white truncate">
          {platform.name}
        </p>
        <p className="text-[11px] text-[#9E99B5] truncate">
          {splash?.subtitle || platform.description}
        </p>
      </div>

      {linkChoiceOpen && safeWebUrl && safeDownloadUrl && (
        <div className="flex items-center gap-1.5 text-[11px]">
          <a
            href={safeWebUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setLinkChoiceOpen(false)}
            className="flex-1 text-center py-1 rounded bg-white/10 hover:bg-white/20 text-white font-semibold truncate"
          >
            Web
          </a>
          <a
            href={safeDownloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setLinkChoiceOpen(false)}
            className="flex-1 text-center py-1 rounded bg-[#FFD24A]/20 hover:bg-[#FFD24A]/30 text-[#FFD24A] font-semibold truncate"
          >
            Download
          </a>
        </div>
      )}

      {notice && <p className="text-[11px] text-[#FFD24A] leading-tight">{notice}</p>}

      <div className="relative z-10 flex flex-col gap-1.5 pt-0.5">
        <button
          type="button"
          onClick={handleLaunch}
          aria-label={`Open ${platform.name} Web or Download link`}
          className="milon-btn-gold w-full min-h-[38px] sm:min-h-[34px] inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap cursor-pointer select-none touch-manipulation"
        >
          <ExternalLink className="w-3 h-3 shrink-0" />
          <span>Web / Download</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenChat(platform.name)}
          aria-label={`Open Live Chat for ${platform.name}`}
          className="milon-btn-neon w-full min-h-[38px] sm:min-h-[34px] inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer select-none touch-manipulation"
        >
          <MessageSquare className="w-3 h-3 shrink-0" />
          <span>Live Chat</span>
        </button>
      </div>
    </div>
  );
}

export function HomePage({
  platforms,
  socialLinks,
  onNavigate,
  onOpenChat,
  onContactAction,
}: HomePageProps) {
  const [desktopBannerError, setDesktopBannerError] = useState(false);
  const [mobileBannerError, setMobileBannerError] = useState(false);
  const [dayKey, setDayKey] = useState<string>(() => getLocalDayKey());

  useEffect(() => {
    const syncDayKey = () => {
      const next = getLocalDayKey();
      setDayKey((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('focus', syncDayKey);
    document.addEventListener('visibilitychange', syncDayKey);
    return () => {
      window.removeEventListener('focus', syncDayKey);
      document.removeEventListener('visibilitychange', syncDayKey);
    };
  }, []);

  const popularPlatforms = useMemo(
    () => pickDailyPopularPlatforms(platforms, dayKey, 4),
    [platforms, dayKey],
  );

  return (
    <div className="relative overflow-x-hidden bg-[#05040A]">
      {/* 1. PREMIUM CINEMATIC HEADER HERO SECTION */}
      <section className="relative border-b border-[#FFD24A]/15 overflow-hidden bg-[#05040A]">
        {/* Ambient Purple / Pink / Gold Glow */}
        <div aria-hidden="true" className="absolute inset-0 milon-ambient-glow pointer-events-none" />

        {/* DESKTOP HERO (lg and up): Uses exact uploaded widescreen artwork without cropping mascot */}
        <div className="hidden lg:flex relative min-h-[590px] xl:min-h-[650px] items-center">
          {!desktopBannerError && (
            <>
              {/* Soft atmospheric backdrop fill on wide viewports */}
              <img
                src={MILON_DESKTOP_HERO_BANNER}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-30 blur-xl scale-105 pointer-events-none select-none"
              />
              {/* Main uploaded MILON desktop hero artwork aligned right with uncropped mascot */}
              <img
                src={MILON_DESKTOP_HERO_BANNER}
                alt="MILON Gaming Hub Mascot Hero"
                referrerPolicy="no-referrer"
                onError={() => setDesktopBannerError(true)}
                className="absolute inset-y-0 right-0 w-full h-full object-contain object-right pointer-events-none select-none"
              />
            </>
          )}

          {/* Measured readability scrim on left text zone + bottom edge blend */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#05040A]/95 via-[#05040A]/72 via-[42%] to-transparent pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#05040A] to-transparent pointer-events-none"
          />

          {/* Left Hero Typography & Actions (Actual HTML Elements) */}
          <div className="relative z-10 max-w-7xl mx-auto px-6 lg:px-8 py-16 w-full">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-xl space-y-5"
            >
              <div className="inline-flex items-center gap-2 text-sm font-extrabold tracking-[0.22em] uppercase text-[#FFD24A] drop-shadow-[0_2px_10px_rgba(255,210,74,0.4)]">
                <Crown className="w-4 h-4 shrink-0" />
                <span>WELCOME TO</span>
              </div>

              <h1
                className="font-display font-extrabold tracking-tight leading-[1.02]"
                style={{ fontSize: 'clamp(2.85rem, 5vw, 4.5rem)', textWrap: 'balance' }}
              >
                <span className="milon-gold-gradient block drop-shadow-[0_6px_28px_rgba(255,210,74,0.45)]">
                  MILON
                </span>
                <span className="text-white block drop-shadow-[0_4px_18px_rgba(0,0,0,0.85)]">
                  GAMING HUB
                </span>
              </h1>

              <p className="text-lg xl:text-xl font-bold text-[#FFE599] tracking-wide drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)]">
                Your Gaming World. One Destination.
              </p>

              <div className="inline-block rounded-xl px-4 py-2.5 bg-gradient-to-r from-[#5B21B6]/75 via-[#7E22CE]/60 to-[#BE185D]/50 border border-[#FFD24A]/35 shadow-[0_8px_26px_rgba(124,58,237,0.32)]">
                <p className="text-base font-semibold text-white">
                  Explore Your Favorite Gaming Platforms.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-3">
                <button
                  type="button"
                  onClick={() => onNavigate('platforms')}
                  className="milon-btn-gold inline-flex items-center gap-2.5 px-7 py-3.5 min-h-[48px] rounded-full text-sm font-extrabold tracking-wide cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <Gamepad2 className="w-4 h-4 shrink-0" />
                  <span>EXPLORE GAMES</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => onOpenChat()}
                  className="milon-btn-neon inline-flex items-center gap-2.5 px-7 py-3.5 min-h-[48px] rounded-full text-sm font-extrabold tracking-wide border border-[#EC4899]/40 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD24A]"
                >
                  <Headset className="w-4 h-4 shrink-0" />
                  <span>CONTACT SUPPORT</span>
                </button>
              </div>
            </motion.div>
          </div>
        </div>

        {/* MOBILE & TABLET HERO (< lg): Matches uploaded reference banner with mascot left & MILON + 2 CTAs right */}
        <div className="lg:hidden relative min-h-[228px] sm:min-h-[340px] md:min-h-[400px] flex items-center overflow-hidden bg-[#05040A]">
          {!mobileBannerError ? (
            <img
              src={MILON_MOBILE_HERO_BANNER}
              alt="MILON Gaming Hub Mascot Banner"
              referrerPolicy="no-referrer"
              onError={() => setMobileBannerError(true)}
              className="absolute inset-0 w-full h-full object-cover object-left pointer-events-none select-none"
            />
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-br from-[#2B124C] via-[#0E091D] to-[#05040A]"
            />
          )}

          {/* Subtle right-side readability scrim leaving left mascot artwork clean & unobstructed */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-l from-[#05040A]/92 via-[#05040A]/58 via-[46%] to-transparent pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[#05040A] to-transparent pointer-events-none"
          />

          <div className="relative z-10 w-full px-3.5 sm:px-6 py-5 sm:py-8 flex justify-end">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="w-[57%] sm:w-[50%] max-w-sm flex flex-col items-end text-right space-y-2 sm:space-y-3.5"
            >
              <div className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.2em] uppercase text-[#FFD24A]">
                <Crown className="w-3.5 h-3.5 shrink-0" />
                <span>WELCOME TO</span>
              </div>

              <h1 className="font-display font-extrabold tracking-tight leading-[0.98]">
                <span className="milon-gold-gradient block text-2xl sm:text-4xl md:text-5xl drop-shadow-[0_4px_18px_rgba(255,210,74,0.45)]">
                  MILON
                </span>
                <span className="text-[11px] sm:text-base md:text-lg font-extrabold tracking-[0.14em] text-white block mt-0.5 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                  GAMING HUB
                </span>
              </h1>

              <p className="text-[11px] sm:text-sm font-semibold text-[#FFE599] leading-snug drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]">
                Your Gaming World.
                <span className="hidden sm:inline"> One Destination.</span>
              </p>

              <div className="flex items-center justify-end gap-2 pt-1 sm:pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('platforms')}
                  aria-label="Explore Games"
                  className="milon-btn-gold inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 min-h-[40px] sm:min-h-[44px] rounded-full text-[11px] sm:text-xs font-extrabold tracking-wide cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Games</span>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenChat()}
                  aria-label="Contact Support"
                  className="milon-btn-neon inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 min-h-[40px] sm:min-h-[44px] rounded-full text-[11px] sm:text-xs font-extrabold tracking-wide border border-[#EC4899]/40 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD24A]"
                >
                  <Headset className="w-3.5 h-3.5 shrink-0" />
                  <span>Support</span>
                </button>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* HOMEPAGE BODY ATMOSPHERE WRAPPER (Below Hero Only) */}
      <div className="relative overflow-hidden milon-body-atmosphere">
        {/* Layer 1: Faint futuristic geometric lattice */}
        <div
          aria-hidden="true"
          className="absolute inset-0 milon-body-grid pointer-events-none"
        />
        {/* Layer 2: Multi-zone radial purple, violet, blue, and soft golden lighting */}
        <div
          aria-hidden="true"
          className="absolute inset-0 milon-body-glows pointer-events-none"
        />
        {/* Layer 3: Subtle floating purple, blue, and golden micro-particles */}
        <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
          {AMBIENT_PARTICLES.map((particle, idx) => (
            <span
              key={idx}
              style={{
                top: particle.top,
                left: particle.left,
                '--drift-duration': particle.duration,
                '--drift-delay': particle.delay,
              } as CSSProperties}
              className={`absolute rounded-full ${particle.size} ${particle.color} milon-particle blur-[0.5px]`}
            />
          ))}
        </div>
        {/* Subtle horizontal atmospheric light transitions inside background layer */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-[44%] h-px bg-gradient-to-r from-transparent via-[#A855F7]/20 to-transparent pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-[70%] h-px bg-gradient-to-r from-transparent via-[#FFD24A]/16 to-transparent pointer-events-none"
        />
        {/* Smooth top & bottom transition fades between Hero / Body / Footer */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[#05040A] to-transparent pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#05040A] to-transparent pointer-events-none"
        />

      {/* 2. Featured Gaming Platforms (All 7 Uploaded Logos Showcase) */}
      <section className="relative z-10 max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-8 sm:py-16 lg:py-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 sm:gap-4 mb-5 sm:mb-10">
          <div className="space-y-1 sm:space-y-2">
            <div className="flex items-center gap-2 text-[#FFD24A] text-[11px] sm:text-xs font-bold uppercase tracking-widest">
              <Crown className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Official Directory</span>
            </div>
            <h2 className="font-display text-xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight milon-gold-gradient">
              Featured Gaming Platforms
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('platforms')}
            className="inline-flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-bold text-[#F472B6] hover:text-[#FFD24A] transition-colors whitespace-nowrap cursor-pointer self-start sm:self-auto"
          >
            <span>Open Full Directory ({platforms.length})</span>
            <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
          {platforms.map((platform) => (
            <PlatformCard
              key={platform.id}
              platform={platform}
              onOpenChat={(name) => onOpenChat(name)}
            />
          ))}
        </div>
      </section>

      {/* 3. Rules & Guidelines + Play More Win Bigger Split Row */}
      <section className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left: Rules & Guidelines Preview */}
          <div className="lg:col-span-7 milon-glass rounded-3xl p-6 sm:p-8 border-[#A855F7]/35 flex flex-col sm:flex-row items-center gap-6">
            <div className="w-40 sm:w-48 shrink-0">
              <MilonMascotAvatar
                size="xl"
                className="drop-shadow-[0_12px_28px_rgba(255,210,74,0.28)]"
              />
            </div>

            <div className="flex-1 space-y-4">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-6 h-6 text-[#FFD24A] shrink-0" />
                <div>
                  <h2 className="font-display text-xl sm:text-2xl font-extrabold milon-gold-gradient">
                    Rules &amp; Guidelines
                  </h2>
                  <p className="text-xs font-semibold text-[#60A5FA]">
                    Play Smart &middot; Play Fair
                  </p>
                </div>
              </div>

              <ul className="space-y-2 text-sm text-[#D6D2E6]">
                {RULE_HIGHLIGHTS.map((rule) => (
                  <li key={rule} className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#FFD24A] shrink-0" />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={() => onNavigate('rules')}
                className="inline-flex items-center gap-2 text-xs font-bold text-[#F472B6] hover:text-[#FFD24A] transition-colors pt-1 cursor-pointer"
              >
                <span>Read Complete Guidelines</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Right: Play More Win Bigger Promotional Showcase */}
          <div className="lg:col-span-5 rounded-3xl p-7 sm:p-8 bg-gradient-to-br from-[#2B124C] via-[#150B2E] to-[#0C1938] border border-[#EC4899]/40 flex flex-col justify-between gap-6 shadow-[0_24px_60px_rgba(147,51,234,0.28)]">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#FFD24A]">
                <Trophy className="w-4 h-4" />
                <span>All-In-One Hub</span>
              </div>
              <h2 className="font-display text-3xl sm:text-4xl font-extrabold leading-tight milon-neon-gradient">
                PLAY MORE WIN BIGGER
              </h2>
              <p className="text-sm text-[#D6D2E6] leading-relaxed">
                Your favorite gaming platforms organized in one sleek destination with instant
                external portal launches and direct support.
              </p>
            </div>

            <div className="flex items-center justify-between gap-4 pt-2">
              <img
                src={MILON_GOLDEN_LOGO}
                alt="MILON Emblem"
                referrerPolicy="no-referrer"
                className="h-16 w-auto object-contain"
              />
              <button
                type="button"
                onClick={() => onNavigate('platforms')}
                className="milon-btn-gold px-5 py-2.5 rounded-full text-xs font-extrabold whitespace-nowrap cursor-pointer"
              >
                Explore Directory
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Popular Games Splash Gallery + Live Support Information */}
      <section className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left: Top Games Artwork Showcase */}
          <div className="lg:col-span-7 milon-glass rounded-3xl p-6 sm:p-8 border-[#3B82F6]/35 flex flex-col justify-between gap-6">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-5 h-5 text-[#FFD24A]" />
                <h2 className="font-display text-xl sm:text-2xl font-extrabold milon-gold-gradient">
                  Popular Game Worlds
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('platforms')}
                className="text-xs font-bold text-[#60A5FA] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                See All &rarr;
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              {popularPlatforms.map((platform) => (
                <PopularGameCard
                  key={platform.id}
                  platform={platform}
                  onOpenChat={(name) => onOpenChat(name)}
                />
              ))}
            </div>
          </div>

          {/* Right: Live Support Messenger Card */}
          <div className="lg:col-span-5 milon-glass rounded-3xl p-6 sm:p-8 border-[#EC4899]/35 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <MessageSquare className="w-5 h-5 text-[#F472B6]" />
                  <h2 className="font-display text-xl font-extrabold text-white">
                    Live Support Chat
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#22C55E]">
                  <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
                  <span>Online</span>
                </span>
              </div>

              <p className="text-sm text-[#C4C0D8] leading-relaxed">
                Start chatting immediately without signing up. Share clickable links, screenshots,
                images, and files directly with MILON administrators.
              </p>

              {/* Visual conversation preview matching the reference layout */}
              <div className="rounded-2xl bg-[#07060D] border border-white/10 p-4 space-y-3 text-xs">
                <div className="flex justify-end">
                  <div className="rounded-2xl rounded-br-sm px-3.5 py-2 bg-gradient-to-r from-[#7C3AED] to-[#EC4899] text-white max-w-[82%]">
                    Hi, can you share the latest Game Vault link?
                  </div>
                </div>
                <div className="flex items-end gap-2">
                  <MilonMascotAvatar size="sm" />
                  <div className="rounded-2xl rounded-bl-sm px-3.5 py-2 bg-[#161326] border border-[#FFD24A]/35 text-[#F8F7FC] max-w-[82%]">
                    Sure! Tap Live Support anytime to continue right where you left off.
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-[#8F8BA6] leading-relaxed">
                Your anonymous Player ID is saved in this browser so past messages reload
                automatically on return visits (unless browser storage is cleared or you change
                devices).
              </p>
            </div>

            <button
              type="button"
              onClick={() => onOpenChat()}
              className="milon-btn-neon w-full py-3.5 px-5 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Open Live Support Now</span>
            </button>
          </div>
        </div>
      </section>

      {/* 5. Separated Follow MILON (Social Pages) & Contact MILON (Direct Messages) */}
      <HomepageSocialSection socialLinks={socialLinks} onContactClick={onContactAction} />
      </div>
    </div>
  );
}
