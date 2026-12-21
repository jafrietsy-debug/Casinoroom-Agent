import { useId } from 'react';
import { ExternalLink, MessageCircle } from 'lucide-react';
import {
  SocialLinkItem,
  SocialLinksConfig,
  resolveContactLinks,
  resolveFollowLinks,
} from '../config/socialLinks';

export function SocialBrandIcon({ id, className = 'w-4 h-4' }: { id: SocialLinkItem['id']; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const igProfileGradId = `milonIgProfile-${uid}`;
  const messengerGradId = `milonMessenger-${uid}`;
  const igDmGradId = `milonIgDm-${uid}`;

  if (id === 'facebook-page') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none">
        <circle cx="12" cy="12" r="11" fill="#1877F2" />
        <path
          d="M15.12 12.87l.48-3.12h-2.99V7.72c0-.85.42-1.69 1.76-1.69h1.36V3.38S14.5 3.17 13.32 3.17c-2.46 0-4.07 1.49-4.07 4.19v2.39H6.51v3.12h2.74V20.5a10.9 10.9 0 003.36 0v-7.63h2.51z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  if (id === 'instagram-profile') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none">
        <defs>
          <linearGradient id={igProfileGradId} x1="2" y1="22" x2="22" y2="2" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F58529" />
            <stop offset="50%" stopColor="#DD2A7B" />
            <stop offset="100%" stopColor="#8134AF" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="20" height="20" rx="6" fill={`url(#${igProfileGradId})`} />
        <rect x="6.5" y="6.5" width="11" height="11" rx="3.5" stroke="#FFFFFF" strokeWidth="1.8" />
        <circle cx="12" cy="12" r="2.6" stroke="#FFFFFF" strokeWidth="1.8" />
        <circle cx="15.7" cy="8.3" r="0.9" fill="#FFFFFF" />
      </svg>
    );
  }

  if (id === 'facebook-messenger') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none">
        <defs>
          <linearGradient id={messengerGradId} x1="3" y1="21" x2="21" y2="3" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0099FF" />
            <stop offset="55%" stopColor="#006AFF" />
            <stop offset="100%" stopColor="#A033FF" />
          </linearGradient>
        </defs>
        <path
          d="M12 2.2C6.37 2.2 2 6.32 2 11.65c0 2.81 1.15 5.34 3.04 7.09.16.14.25.35.26.57l.05 1.8c.02.58.62.95 1.14.72l2.01-.89c.17-.08.36-.1.54-.05.94.26 1.94.4 2.96.4 5.63 0 10-4.12 10-9.45C22 6.32 17.63 2.2 12 2.2z"
          fill={`url(#${messengerGradId})`}
        />
        <path
          d="M15.86 9.54l-2.96 4.7a1.5 1.5 0 01-2.16.4l-2.34-1.76a.6.6 0 00-.72 0l-3.16 2.4c-.42.32-.97-.18-.69-.63l2.96-4.7a1.5 1.5 0 012.16-.4l2.34 1.76a.6.6 0 00.72 0l3.16-2.4c.42-.32.97.18.69.63z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none">
      <defs>
        <linearGradient id={igDmGradId} x1="2" y1="22" x2="22" y2="2" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#EC4899" />
          <stop offset="55%" stopColor="#D946EF" />
          <stop offset="100%" stopColor="#8B5CF6" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="10.5" fill={`url(#${igDmGradId})`} />
      <path
        d="M17.5 7.2L6.6 11.4c-.6.23-.58 1.09.03 1.29l2.9.95 1.1 3.3c.18.55.88.72 1.28.3l1.62-1.66 2.94 2.16c.52.38 1.26.08 1.38-.55l1.52-8.76c.12-.7-.54-1.28-1.2-1.03zM10.1 13.1l5.2-3.6-4.05 4.45-.36 1.52-.79-2.37z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

/**
 * Compact header social bar for desktop screens:
 * Keeps "Follow MILON" (profiles) and "Contact MILON" (direct messages) visually and semantically separated.
 */
export function HeaderSocialBar({
  socialLinks,
  onContactClick,
}: {
  socialLinks?: Partial<SocialLinksConfig>;
  onContactClick?: (linkId: string) => void;
}) {
  const followLinks = resolveFollowLinks(socialLinks);
  const contactLinks = resolveContactLinks(socialLinks);

  return (
    <div className="hidden lg:flex items-center gap-2.5 xl:gap-3 shrink-0">
      <div
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-white/10 bg-white/[0.03] whitespace-nowrap"
        role="group"
        aria-label="Follow MILON"
      >
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#B4B0C8] pr-0.5 whitespace-nowrap">
          Follow MILON
        </span>
        {followLinks.map((link) => (
          <a
            key={link.id}
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={link.ariaLabel}
            title={link.label}
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 hover:border-[#FFD24A]/50 transition-all shrink-0"
          >
            <SocialBrandIcon id={link.id} className="w-4 h-4" />
          </a>
        ))}
      </div>

      <div
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-[#EC4899]/25 bg-[#EC4899]/[0.06] whitespace-nowrap"
        role="group"
        aria-label="Contact MILON"
      >
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#F472B6] pr-0.5 whitespace-nowrap">
          Contact MILON
        </span>
        {contactLinks.map((link) => (
          <a
            key={link.id}
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onContactClick?.(link.id)}
            aria-label={link.ariaLabel}
            title={link.label}
            className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 hover:border-[#F472B6]/60 transition-all shrink-0"
          >
            <SocialBrandIcon id={link.id} className="w-4 h-4" />
          </a>
        ))}
      </div>
    </div>
  );
}

/**
 * Mobile navigation drawer social sections:
 * Separates Follow MILON and Contact MILON cleanly inside the mobile menu.
 */
export function MobileDrawerSocialSection({
  socialLinks,
  onContactClick,
}: {
  socialLinks?: Partial<SocialLinksConfig>;
  onContactClick?: (linkId: string) => void;
}) {
  const followLinks = resolveFollowLinks(socialLinks);
  const contactLinks = resolveContactLinks(socialLinks);

  return (
    <div className="pt-3 mt-2 border-t border-white/10 grid grid-cols-1 gap-3">
      <div className="space-y-1.5">
        <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#FFD24A]">
          Follow MILON
        </p>
        <div className="grid grid-cols-2 gap-2">
          {followLinks.map((link) => (
            <a
              key={link.id}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={link.ariaLabel}
              className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 hover:border-[#FFD24A]/50 text-xs font-bold text-white transition-colors"
            >
              <SocialBrandIcon id={link.id} className="w-4 h-4 shrink-0" />
              <span className="truncate">{link.label}</span>
            </a>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#F472B6]">
          Contact MILON
        </p>
        <div className="grid grid-cols-2 gap-2">
          {contactLinks.map((link) => (
            <a
              key={link.id}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onContactClick?.(link.id)}
              aria-label={link.ariaLabel}
              className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[#EC4899]/[0.07] border border-[#EC4899]/25 hover:border-[#F472B6]/60 text-xs font-bold text-white transition-colors"
            >
              <SocialBrandIcon id={link.id} className="w-4 h-4 shrink-0" />
              <span className="truncate">{link.shortLabel}</span>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Homepage separated cards for Follow MILON (social profiles) and Contact MILON (direct messages).
 */
export function HomepageSocialSection({
  socialLinks,
  onContactClick,
}: {
  socialLinks?: Partial<SocialLinksConfig>;
  onContactClick?: (linkId: string) => void;
}) {
  const followLinks = resolveFollowLinks(socialLinks);
  const contactLinks = resolveContactLinks(socialLinks);

  return (
    <section
      aria-label="Follow and Contact MILON"
      className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16 sm:pb-20"
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* FOLLOW / SOCIAL ACCOUNTS */}
        <div className="milon-glass rounded-3xl p-6 sm:p-7 border-[#FFD24A]/30 flex flex-col justify-between gap-5">
          <div className="space-y-1.5">
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#FFD24A]">
              Social Accounts
            </span>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
              Follow MILON
            </h2>
            <p className="text-xs sm:text-sm text-[#B4B0C8]">
              Visit MILON&apos;s official social pages for news, releases, and community highlights.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {followLinks.map((link) => (
              <a
                key={link.id}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={link.ariaLabel}
                className="group flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#07060D] border border-white/12 hover:border-[#FFD24A]/60 transition-all hover:-translate-y-0.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                    <SocialBrandIcon id={link.id} className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate group-hover:text-[#FFD24A] transition-colors">
                      {link.label}
                    </p>
                    <p className="text-[11px] text-[#9E99B5] truncate">{link.subtitle}</p>
                  </div>
                </div>
                <ExternalLink className="w-4 h-4 text-[#8F8BA6] group-hover:text-[#FFD24A] shrink-0" />
              </a>
            ))}
          </div>
        </div>

        {/* DIRECT MESSAGE / CONTACT */}
        <div className="milon-glass rounded-3xl p-6 sm:p-7 border-[#EC4899]/35 flex flex-col justify-between gap-5">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#F472B6]">
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Direct Message</span>
            </span>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
              Contact MILON
            </h2>
            <p className="text-xs sm:text-sm text-[#B4B0C8]">
              Send a direct message straight to MILON support via Messenger or Instagram DM.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {contactLinks.map((link) => (
              <a
                key={link.id}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onContactClick?.(link.id)}
                aria-label={link.ariaLabel}
                className="group flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#07060D] border border-[#EC4899]/25 hover:border-[#F472B6]/70 transition-all hover:-translate-y-0.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#EC4899]/10 border border-[#EC4899]/25 flex items-center justify-center shrink-0">
                    <SocialBrandIcon id={link.id} className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate group-hover:text-[#F472B6] transition-colors">
                      {link.label}
                    </p>
                    <p className="text-[11px] text-[#9E99B5] truncate">{link.subtitle}</p>
                  </div>
                </div>
                <ExternalLink className="w-4 h-4 text-[#8F8BA6] group-hover:text-[#F472B6] shrink-0" />
              </a>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Footer separated strip keeping Follow MILON and Contact MILON in distinct groups.
 */
export function FooterSocialSection({
  socialLinks,
  onContactClick,
}: {
  socialLinks?: Partial<SocialLinksConfig>;
  onContactClick?: (linkId: string) => void;
}) {
  const followLinks = resolveFollowLinks(socialLinks);
  const contactLinks = resolveContactLinks(socialLinks);

  return (
    <div className="mt-8 pt-6 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-6">
      <div className="space-y-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#FFD24A]">
          Follow MILON
        </h3>
        <div className="flex flex-wrap gap-2.5">
          {followLinks.map((link) => (
            <a
              key={link.id}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={link.ariaLabel}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 hover:border-[#FFD24A]/55 text-xs font-semibold text-white hover:text-[#FFD24A] transition-colors"
            >
              <SocialBrandIcon id={link.id} className="w-4 h-4 shrink-0" />
              <span>{link.label}</span>
              <ExternalLink className="w-3 h-3 opacity-60 shrink-0" />
            </a>
          ))}
        </div>
      </div>

      <div className="space-y-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#F472B6]">
          Contact MILON
        </h3>
        <div className="flex flex-wrap gap-2.5">
          {contactLinks.map((link) => (
            <a
              key={link.id}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onContactClick?.(link.id)}
              aria-label={link.ariaLabel}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#EC4899]/[0.06] border border-[#EC4899]/25 hover:border-[#F472B6]/70 text-xs font-semibold text-white hover:text-[#F472B6] transition-colors"
            >
              <SocialBrandIcon id={link.id} className="w-4 h-4 shrink-0" />
              <span>{link.label}</span>
              <ExternalLink className="w-3 h-3 opacity-60 shrink-0" />
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
