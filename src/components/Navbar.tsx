import { useState } from 'react';
import { Gift, Menu, MessageSquare, X } from 'lucide-react';
import { PageView } from '../types';
import type { SocialLinksConfig } from '../config/socialLinks';
import { MILON_HEADER_LOGO } from './BrandAssets';
import { PWAInstallButton } from './PWAInstallButton';
import { HeaderSocialBar, MobileDrawerSocialSection } from './SocialBrandLinks';

interface NavbarProps {
  currentPage: PageView;
  socialLinks?: Partial<SocialLinksConfig>;
  onNavigate: (page: PageView) => void;
  onOpenChat: () => void;
  onContactAction?: (linkId: string) => void;
  onOpenInstallPopup?: () => void;
  onOpenBenefits?: (tab?: 'bonus' | 'cashout') => void;
  unreadCount: number;
}

const NAV_ITEMS: { id: PageView; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'platforms', label: 'Platforms' },
  { id: 'rules', label: 'Rules' },
];

export function Navbar({
  currentPage,
  socialLinks,
  onNavigate,
  onOpenChat,
  onContactAction,
  onOpenInstallPopup,
  onOpenBenefits,
  unreadCount,
}: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  const handleNav = (page: PageView) => {
    onNavigate(page);
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#FFD24A]/20 bg-[#06040E]/88 shadow-[0_10px_35px_rgba(0,0,0,0.65)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-[72px] flex items-center justify-between gap-4 lg:gap-8">
        {/* Zone 1: Uploaded Golden MILON Header Logo */}
        <button
          type="button"
          onClick={() => handleNav('home')}
          aria-label="MILON Gaming Hub Home"
          className="inline-flex items-center whitespace-nowrap shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD24A] cursor-pointer transition-transform duration-200 hover:scale-[1.03]"
        >
          {!logoFailed ? (
            <img
              src={MILON_HEADER_LOGO}
              alt="MILON"
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              className="h-10 sm:h-12 w-auto max-w-[165px] sm:max-w-[210px] object-contain drop-shadow-[0_4px_14px_rgba(255,210,74,0.35)]"
            />
          ) : (
            <span className="font-display text-xl sm:text-2xl font-extrabold tracking-[0.14em] milon-gold-gradient">
              MILON
            </span>
          )}
        </button>

        {/* Zone 2: Clean Golden-Highlighted Navigation Links */}
        <nav className="hidden md:flex items-center gap-6 xl:gap-9" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const active = currentPage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`group relative py-2 text-sm font-bold tracking-wide transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD24A] rounded ${
                  active
                    ? 'text-[#FFD24A] drop-shadow-[0_0_10px_rgba(255,210,74,0.5)]'
                    : 'text-[#E3DFF2] hover:text-[#FFE484] hover:-translate-y-0.5'
                }`}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className={`absolute bottom-0 left-0 right-0 h-0.5 rounded-full transition-all duration-200 ${
                    active
                      ? 'opacity-100 scale-x-100 bg-gradient-to-r from-[#FFD24A] via-[#F59E0B] to-[#EC4899] shadow-[0_0_12px_rgba(255,210,74,0.85)]'
                      : 'opacity-0 scale-x-50 group-hover:opacity-70 group-hover:scale-x-100 bg-gradient-to-r from-[#FFD24A] to-[#EC4899]'
                  }`}
                />
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Separated Social/Contact Groups + Live Support CTA + Compact Mobile Toggle */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          {currentPage !== 'admin' && (
            <>
              <PWAInstallButton
                compact
                className="hidden sm:inline-flex"
                onOpenInstallModal={onOpenInstallPopup}
              />
              {onOpenBenefits && (
                <button
                  type="button"
                  onClick={() => onOpenBenefits('bonus')}
                  aria-label="App Bonus and Cashout Center"
                  title="App Bonus & Cashout"
                  className="hidden lg:inline-flex items-center gap-1.5 rounded-xl border border-[#FFD24A]/30 bg-[#120D22]/85 hover:border-[#FFD24A]/65 text-[#F8E596] px-2.5 py-2 min-h-[38px] text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Gift className="w-3.5 h-3.5 text-[#FFD24A] shrink-0" />
                  <span className="hidden xl:inline">Bonus &amp; Cashout</span>
                </button>
              )}
            </>
          )}
          <HeaderSocialBar socialLinks={socialLinks} onContactClick={onContactAction} />
          <button
            type="button"
            onClick={onOpenChat}
            className="milon-btn-gold inline-flex items-center gap-2 px-3.5 sm:px-5 py-2 sm:py-2.5 min-h-[40px] rounded-full text-xs sm:text-sm font-extrabold whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <MessageSquare className="w-4 h-4 shrink-0" />
            <span>Live Support</span>
            {unreadCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 text-[11px] leading-none font-mono font-bold rounded-full bg-[#09070D] text-[#FFD24A]">
                {unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-xl border border-[#FFD24A]/30 bg-[#120D22]/85 text-[#FFD24A] hover:border-[#FFD24A]/70 transition-colors cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Compact Mobile Drawer */}
      {mobileOpen && (
        <div className="md:hidden border-t border-[#FFD24A]/20 bg-[#080512]/95 backdrop-blur-md px-4 py-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const active = currentPage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full text-left px-4 py-3 rounded-xl text-sm font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-[#FFD24A]/20 via-[#A855F7]/20 to-[#EC4899]/15 text-[#FFD24A] border border-[#FFD24A]/40'
                    : 'text-[#DCD8EC] hover:bg-white/6 hover:text-[#FFE484]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <MobileDrawerSocialSection socialLinks={socialLinks} onContactClick={onContactAction} />
          {currentPage !== 'admin' && (
            <div className="pt-2 flex flex-wrap items-center gap-2">
              <PWAInstallButton compact onOpenInstallModal={() => {
                setMobileOpen(false);
                onOpenInstallPopup?.();
              }} />
              {onOpenBenefits && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenBenefits('bonus');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#FFD24A]/35 bg-[#120D22] text-[#FFD24A] px-3 py-2 min-h-[38px] text-xs font-bold cursor-pointer"
                >
                  <Gift className="w-3.5 h-3.5 shrink-0" />
                  <span>Bonus &amp; Cashout</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </header>
  );
}
