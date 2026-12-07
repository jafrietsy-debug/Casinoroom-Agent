export interface SocialLinkItem {
  id: 'facebook-page' | 'instagram-profile' | 'facebook-messenger' | 'instagram-dm';
  label: string;
  shortLabel: string;
  subtitle: string;
  href: string;
  ariaLabel: string;
}

/**
 * FOLLOW / SOCIAL ACCOUNTS — Strictly profile/page links only.
 * Never mix with direct messaging URLs.
 */
export const FOLLOW_MILON_LINKS: readonly SocialLinkItem[] = [
  {
    id: 'facebook-page',
    label: 'Facebook Page',
    shortLabel: 'Facebook',
    subtitle: 'Official Facebook Page',
    href: 'https://www.facebook.com/milongaminghub',
    ariaLabel: 'Follow MILON Facebook Page (opens in new tab)',
  },
  {
    id: 'instagram-profile',
    label: 'Instagram Profile',
    shortLabel: 'Instagram',
    subtitle: 'Official Instagram Profile',
    href: 'https://www.instagram.com/milongaminghub/',
    ariaLabel: 'Follow MILON Instagram Profile (opens in new tab)',
  },
] as const;

/**
 * DIRECT MESSAGE / CONTACT — Strictly direct messaging links only.
 * Never mix with social profile URLs.
 */
export const CONTACT_MILON_LINKS: readonly SocialLinkItem[] = [
  {
    id: 'facebook-messenger',
    label: 'Facebook Messenger',
    shortLabel: 'Messenger',
    subtitle: 'Direct chat via Messenger',
    href: 'https://m.me/milongaminghub',
    ariaLabel: 'Contact MILON on Facebook Messenger (opens in new tab)',
  },
  {
    id: 'instagram-dm',
    label: 'Instagram DM',
    shortLabel: 'Instagram DM',
    subtitle: 'Direct message on Instagram',
    href: 'https://ig.me/m/milongaminghub',
    ariaLabel: 'Contact MILON via Instagram DM (opens in new tab)',
  },
] as const;
