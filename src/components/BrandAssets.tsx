import { useEffect, useState } from 'react';
import { Crown, Sparkles } from 'lucide-react';
import { resolveAttachmentDataUrl } from '../services/attachmentService';

export const MILON_MASCOT_CUTOUT =
  '/assets/aistudio/9fdcf656-d4c8-4ea2-a826-f80c583a22f5_removalai_preview__1__06fa0962.png';
export const MILON_GOLDEN_LOGO =
  '/assets/aistudio/MILON_Golden_Gaming_Bulldog_header_Logo__1__184f177b.png';
export const MILON_HEADER_LOGO =
  '/assets/aistudio/MILON_Golden_Gaming_Bulldog_header_Logo__1__184f177b.png';
export const MILON_DESKTOP_HERO_BANNER =
  '/assets/aistudio/Banner_hero_image_for_web_7c8b6e5e.png';
export const MILON_MOBILE_HERO_BANNER =
  '/assets/aistudio/Moblie_size_Banner_hero_iamge__1__636e4b67.png';

export const PLATFORM_UPLOADED_LOGOS: Record<string, string> = {
  'ultra-panda': '/assets/aistudio/Ultra_Panda_Gaming_Logo__1__88f8f338.png',
  vblink: '/assets/aistudio/Vblink_Casino_Mascot_Logo_46d6b82b.png',
  'game-vault': '/assets/aistudio/Neon_GAME_VAULT_Casino_Emblem_5655375a.png',
  juwa: '/assets/aistudio/Welcome_to_Fabulous_JUWA_Online_6a031f15.png',
  'orion-star': '/assets/aistudio/Orion_Stars_Cosmic_Casino_Banner_af12d027.png',
  'fire-kirin': '/assets/aistudio/Neon_Fire_Kirin_Jackpot_Banner__1__3ace25bb.png',
  'panda-master': '/assets/aistudio/Panda_Master__Golden_Temple_Fortune_d45ad8be.png',
};

const LEGACY_ASSET_REMAP: Record<string, string> = {
  '/assets/aistudio/9fdcf656-d4c8-4ea2-a826-f80c583a22f5_removalai_preview_5dbbed22.png':
    MILON_MASCOT_CUTOUT,
  '/assets/aistudio/Banner_hero_iange_8cfd4fb3.png': MILON_DESKTOP_HERO_BANNER,
  '/assets/aistudio/MILON_Golden_Gaming_Bulldog_Logo_4dee455d.png': MILON_GOLDEN_LOGO,
  '/assets/aistudio/MILON_Golden_Gaming_Bulldog_header_Logo_4dee455d.png': MILON_HEADER_LOGO,
  '/assets/aistudio/Ultra_Panda_Gaming_Logo_54e94275.png': PLATFORM_UPLOADED_LOGOS['ultra-panda'],
  '/assets/aistudio/Ultra_Panda__Golden_Fortune_Splash_79f6a7a0.png':
    '/assets/aistudio/Ultra_Panda__Golden_Fortune_Splash_9093c830.png',
  '/assets/aistudio/Vblink_Casino_Mascot_Logo_f184387d.png': PLATFORM_UPLOADED_LOGOS.vblink,
  '/assets/aistudio/Vblink_Neon_Casino_Adventure_c18559da.png':
    '/assets/aistudio/Vblink_Neon_Casino_Adventure_thumba_b9e152ed.png',
  '/assets/aistudio/Neon_GAME_VAULT_Casino_Emblem_d887c8f6.png':
    PLATFORM_UPLOADED_LOGOS['game-vault'],
  '/assets/aistudio/Welcome_to_Fabulous_JUWA_Online_5c8b58e9.png': PLATFORM_UPLOADED_LOGOS.juwa,
  '/assets/aistudio/Neon_JUWA_Casino_Welcome_Banner_885ba94c.png':
    '/assets/aistudio/Neon_JUWA_Casino_Welcome_Banner_17583690.png',
  '/assets/aistudio/Orion_Stars_Cosmic_Casino_Banner_fe66225d.png':
    PLATFORM_UPLOADED_LOGOS['orion-star'],
  '/assets/aistudio/Neon_Fire_Kirin_Jackpot_Banner_579c1f84.png':
    PLATFORM_UPLOADED_LOGOS['fire-kirin'],
  '/assets/aistudio/Neon_Fire_Kirin_Jackpot_Banner__1__579c1f84.png':
    PLATFORM_UPLOADED_LOGOS['fire-kirin'],
  '/assets/aistudio/Panda_Master__Golden_Temple_Fortune_3f219a68.png':
    PLATFORM_UPLOADED_LOGOS['panda-master'],
};

export function resolveBrandAssetUrl(url: string): string {
  const trimmed = url.trim();
  return LEGACY_ASSET_REMAP[trimmed] || trimmed;
}

export const PLATFORM_SPLASH_BANNERS = [
  {
    id: 'ultra-panda',
    title: 'Ultra Panda',
    subtitle: 'Golden Fortune Arcade',
    platform: 'Ultra Panda',
    image: '/assets/aistudio/Ultra_Panda__Golden_Fortune_Splash_9093c830.png',
    accent: 'border-[#FFD24A]/45 hover:border-[#FFD24A]',
  },
  {
    id: 'vblink',
    title: 'Vblink',
    subtitle: 'Neon Casino Adventure',
    platform: 'Vblink',
    image: '/assets/aistudio/Vblink_Neon_Casino_Adventure_thumba_b9e152ed.png',
    accent: 'border-[#A855F7]/45 hover:border-[#A855F7]',
  },
  {
    id: 'game-vault',
    title: 'Game Vault',
    subtitle: 'Diamond Vault Classics',
    platform: 'Game Vault',
    image: '/assets/aistudio/Neon_GAME_VAULT_Casino_Emblem_5655375a.png',
    accent: 'border-[#3B82F6]/45 hover:border-[#3B82F6]',
  },
  {
    id: 'juwa',
    title: 'Juwa',
    subtitle: 'Fabulous Neon Rooms',
    platform: 'Juwa',
    image: '/assets/aistudio/Neon_JUWA_Casino_Welcome_Banner_17583690.png',
    accent: 'border-[#EC4899]/45 hover:border-[#EC4899]',
  },
  {
    id: 'orion-star',
    title: 'Orion Stars',
    subtitle: 'Cosmic Star Reels',
    platform: 'Orion Stars',
    image: '/assets/aistudio/Orion_Stars_Cosmic_Casino_Banner_af12d027.png',
    accent: 'border-[#38BDF8]/45 hover:border-[#38BDF8]',
  },
  {
    id: 'fire-kirin',
    title: 'Fire Kirin',
    subtitle: 'Dragon Jackpot Arena',
    platform: 'Fire Kirin',
    image: '/assets/aistudio/Neon_Fire_Kirin_Jackpot_Banner__1__3ace25bb.png',
    accent: 'border-[#F87171]/45 hover:border-[#F87171]',
  },
  {
    id: 'panda-master',
    title: 'Panda Master',
    subtitle: 'Golden Temple Fortune',
    platform: 'Panda Master',
    image: '/assets/aistudio/Panda_Master__Golden_Temple_Fortune_d45ad8be.png',
    accent: 'border-[#34D399]/45 hover:border-[#34D399]',
  },
];

export const PLATFORM_SPLASH_BY_KEY = Object.fromEntries(
  PLATFORM_SPLASH_BANNERS.map((banner) => [banner.id, banner]),
);

export function MilonMascotAvatar({
  size = 'md',
  variant = 'cutout',
  className = '',
}: {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'cutout' | 'badge';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  const dims =
    size === 'sm'
      ? 'w-9 h-9'
      : size === 'md'
        ? 'w-14 h-14'
        : size === 'lg'
          ? 'w-28 h-28'
          : 'w-full h-full';

  const src = variant === 'badge' ? MILON_GOLDEN_LOGO : MILON_MASCOT_CUTOUT;

  if (failed) {
    return (
      <div
        className={`${dims} rounded-2xl bg-gradient-to-br from-[#23143D] via-[#0B0A14] to-[#241A08] border border-[#FFD24A]/40 flex flex-col items-center justify-center text-[#FFD24A] ${className}`}
      >
        <Crown className="w-1/2 h-1/2" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt="MILON Royal Gaming Mascot"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${dims} object-contain ${className}`}
    />
  );
}

export function PlatformCrest({
  logoKey,
  logoUrl,
  name,
  accentColor = 'gold',
}: {
  logoKey: string;
  logoUrl?: string;
  name: string;
  accentColor?: string;
}) {
  const [imgError, setImgError] = useState(false);
  const fallbackUploaded = PLATFORM_UPLOADED_LOGOS[logoKey] || '';
  const normalizedLogo = logoUrl ? resolveBrandAssetUrl(logoUrl) : '';
  const effectiveLogo = normalizedLogo || fallbackUploaded;

  const [resolvedSrc, setResolvedSrc] = useState<string | null>(
    effectiveLogo && !effectiveLogo.startsWith('att_') ? effectiveLogo : null,
  );

  useEffect(() => {
    setImgError(false);
    if (!effectiveLogo) {
      setResolvedSrc(null);
      return;
    }
    if (!effectiveLogo.startsWith('att_')) {
      setResolvedSrc(effectiveLogo);
      return;
    }
    let active = true;
    resolveAttachmentDataUrl(effectiveLogo, '').then((url) => {
      if (active) setResolvedSrc(url);
    });
    return () => {
      active = false;
    };
  }, [effectiveLogo]);

  const frameGlow =
    accentColor === 'purple'
      ? 'from-[#9333EA]/25 via-[#130D24] to-[#08070F] border-[#A855F7]/45'
      : accentColor === 'blue'
        ? 'from-[#3B82F6]/25 via-[#0B1426] to-[#08070F] border-[#60A5FA]/45'
        : accentColor === 'pink'
          ? 'from-[#EC4899]/25 via-[#240B1C] to-[#08070F] border-[#F472B6]/45'
          : accentColor === 'crimson'
            ? 'from-[#EF4444]/25 via-[#240B0E] to-[#08070F] border-[#F87171]/45'
            : accentColor === 'emerald'
              ? 'from-[#10B981]/25 via-[#081F18] to-[#08070F] border-[#34D399]/45'
              : 'from-[#FFD24A]/25 via-[#211806] to-[#08070F] border-[#FFD24A]/45';

  // Preserve original aspect ratio with object-contain across every viewport
  return (
    <div
      className={`relative w-full aspect-[4/3] rounded-xl bg-gradient-to-b ${frameGlow} border p-1.5 sm:p-3 flex items-center justify-center overflow-hidden shadow-inner`}
    >
      {resolvedSrc && !imgError ? (
        <img
          src={resolvedSrc}
          alt={`${name} official logo`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-contain drop-shadow-[0_6px_18px_rgba(0,0,0,0.65)] transition-transform duration-200 group-hover:scale-[1.04]"
        />
      ) : (
        <div className="flex flex-col items-center justify-center text-[#FFD24A] gap-1">
          <Sparkles className="w-7 h-7" />
          <span className="font-display text-lg font-extrabold tracking-tight text-center">
            {name}
          </span>
        </div>
      )}
    </div>
  );
}
