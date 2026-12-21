import { Crown, MessageSquare, ShieldCheck } from 'lucide-react';
import { PageView } from '../types';
import type { SocialLinksConfig } from '../config/socialLinks';
import { MILON_GOLDEN_LOGO } from './BrandAssets';
import { FooterSocialSection } from './SocialBrandLinks';

interface FooterProps {
  socialLinks?: Partial<SocialLinksConfig>;
  onNavigate: (page: PageView) => void;
  onOpenChat: () => void;
  onContactAction?: (linkId: string) => void;
}

export function Footer({ socialLinks, onNavigate, onOpenChat, onContactAction }: FooterProps) {
  return (
    <footer className="border-t border-white/10 bg-[#05040A] text-[#B4B0C8]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 items-start">
          <div className="md:col-span-5 space-y-4">
            <img
              src={MILON_GOLDEN_LOGO}
              alt="MILON — Your Gaming World. One Destination."
              referrerPolicy="no-referrer"
              className="h-20 w-auto object-contain"
            />
            <p className="text-xs leading-relaxed text-[#8F8BA6] max-w-md">
              MILON is a curated gaming hub directory and real-time player support center.
              External platforms launch in a new browser tab and are never embedded inside MILON.
            </p>
          </div>

          <div className="md:col-span-2 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#FFD24A]">
              Quick Links
            </h3>
            <ul className="space-y-2 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('home')}
                  className="hover:text-[#FFD24A] transition-colors cursor-pointer"
                >
                  Home
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('platforms')}
                  className="hover:text-[#FFD24A] transition-colors cursor-pointer"
                >
                  Platforms
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('rules')}
                  className="hover:text-[#FFD24A] transition-colors cursor-pointer"
                >
                  Rules
                </button>
              </li>
            </ul>
          </div>

          <div className="md:col-span-2 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#F472B6]">
              Support
            </h3>
            <ul className="space-y-2 text-sm">
              <li>
                <button
                  type="button"
                  onClick={onOpenChat}
                  className="hover:text-[#FFD24A] transition-colors cursor-pointer"
                >
                  Live Chat
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('rules')}
                  className="hover:text-[#FFD24A] transition-colors cursor-pointer"
                >
                  Responsible Play
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('rules')}
                  className="hover:text-[#FFD24A] transition-colors cursor-pointer"
                >
                  File Guidelines
                </button>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3 space-y-3">
            <div className="rounded-2xl p-4 bg-gradient-to-br from-[#1C142B] via-[#0E0B18] to-[#231908] border border-[#FFD24A]/35 space-y-2">
              <div className="flex items-center gap-2 text-[#FFD24A]">
                <Crown className="w-5 h-5" />
                <span className="font-display text-sm font-bold">Play Smart. Play Fair.</span>
              </div>
              <p className="text-xs text-[#A5A0BD]">
                Need an updated link or quick help? Reach support instantly without signing up.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={onOpenChat}
                  className="milon-btn-neon inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Live Chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('rules')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 text-xs font-medium text-white hover:border-[#FFD24A]/50 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#34D399]" />
                  <span>18+ Info</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <FooterSocialSection socialLinks={socialLinks} onContactClick={onContactAction} />

        <div className="mt-8 pt-6 border-t border-white/8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#797592]">
          <span>&copy; {new Date().getFullYear()} MILON Gaming Hub. All rights reserved.</span>
          <span>Your Gaming World. One Destination.</span>
        </div>
      </div>
    </footer>
  );
}
