export interface SocialLinkItem {
  id: 'facebook-page' | 'instagram-profile' | 'facebook-messenger' | 'instagram-dm';
  label: string;
  shortLabel: string;
  subtitle: string;
  href: string;
  ariaLabel: string;
}

export interface SocialLinksConfig {
  facebookPageUrl: string;
  instagramProfileUrl: string;
  facebookMessengerUrl: string;
  instagramDmUrl: string;
}

export const SOCIAL_URL_MAX_LENGTH = 500;

export const DEFAULT_SOCIAL_LINKS: SocialLinksConfig = {
  facebookPageUrl: 'https://www.facebook.com/vblinkcasinogames01',
  instagramProfileUrl: 'https://www.instagram.com/milongaminghub/',
  facebookMessengerUrl: 'https://m.me/vblinkcasinogames01',
  instagramDmUrl: 'https://ig.me/m/milongaminghub',
};

/**
 * Validates that a non-empty URL uses http:// or https:// with a valid hostname.
 */
export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > SOCIAL_URL_MAX_LENGTH) return false;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function resolveSafeSocialUrl(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return isSafeHttpUrl(trimmed) ? trimmed : fallback;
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
    href: DEFAULT_SOCIAL_LINKS.facebookPageUrl,
    ariaLabel: 'Follow MILON Facebook Page (opens in new tab)',
  },
  {
    id: 'instagram-profile',
    label: 'Instagram Profile',
    shortLabel: 'Instagram',
    subtitle: 'Official Instagram Profile',
    href: DEFAULT_SOCIAL_LINKS.instagramProfileUrl,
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
    href: DEFAULT_SOCIAL_LINKS.facebookMessengerUrl,
    ariaLabel: 'Contact MILON on Facebook Messenger (opens in new tab)',
  },
  {
    id: 'instagram-dm',
    label: 'Instagram DM',
    shortLabel: 'Instagram DM',
    subtitle: 'Direct message on Instagram',
    href: DEFAULT_SOCIAL_LINKS.instagramDmUrl,
    ariaLabel: 'Contact MILON via Instagram DM (opens in new tab)',
  },
] as const;

export function resolveFollowLinks(config?: Partial<SocialLinksConfig>): SocialLinkItem[] {
  return FOLLOW_MILON_LINKS.map((item) => {
    if (item.id === 'facebook-page') {
      return {
        ...item,
        href: resolveSafeSocialUrl(config?.facebookPageUrl, DEFAULT_SOCIAL_LINKS.facebookPageUrl),
      };
    }
    return {
      ...item,
      href: resolveSafeSocialUrl(
        config?.instagramProfileUrl,
        DEFAULT_SOCIAL_LINKS.instagramProfileUrl,
      ),
    };
  });
}

export function resolveContactLinks(config?: Partial<SocialLinksConfig>): SocialLinkItem[] {
  return CONTACT_MILON_LINKS.map((item) => {
    if (item.id === 'facebook-messenger') {
      return {
        ...item,
        href: resolveSafeSocialUrl(
          config?.facebookMessengerUrl,
          DEFAULT_SOCIAL_LINKS.facebookMessengerUrl,
        ),
      };
    }
    return {
      ...item,
      href: resolveSafeSocialUrl(config?.instagramDmUrl, DEFAULT_SOCIAL_LINKS.instagramDmUrl),
    };
  });
}
