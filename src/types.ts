export type PageView = 'home' | 'platforms' | 'rules' | 'admin';

export type PlatformAvailability = 'online' | 'maintenance' | 'coming_soon' | 'vip_only';
export type PlatformAccent = 'gold' | 'purple' | 'blue' | 'pink' | 'crimson' | 'emerald';

export interface PlatformItem {
  id: string;
  name: string;
  description: string;
  logoKey: string;
  logoUrl: string;
  webUrl: string;
  downloadUrl: string;
  availability: PlatformAvailability;
  accentColor: PlatformAccent;
  sortOrder: number;
  updatedAt?: Date | null;
}

export interface ConversationRecord {
  playerId: string;
  displayName: string;
  deviceLabel: string;
  isOnline: boolean;
  lastSeen: Date | null;
  lastMessagePreview: string;
  lastMessageAt: Date | null;
  lastMessageSender: 'player' | 'admin' | 'system';
  unreadByAdmin: number;
  unreadByPlayer: number;
  adminLastReadAt: Date | null;
  playerLastReadAt: Date | null;
  status: 'active' | 'archived';
  isPinned: boolean;
  pinnedAt: Date | null;
  isDeleted: boolean;
  deletedAt: Date | null;
  appInstalled?: boolean;
  notificationStatus?: 'on' | 'off' | 'blocked';
  countryCode?: string;
  countryName?: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export type PlayerNotificationStatus = 'on' | 'off' | 'blocked';

export interface AdminReplyMeta {
  id: string;
  playerId: string;
  adminName: string;
  adminEmail: string;
  createdAt: Date | null;
}

export type MessageType = 'text' | 'image' | 'file' | 'link';
export type SenderRole = 'player' | 'admin';

export interface ChatMessageRecord {
  id: string;
  playerId: string;
  sender: SenderRole;
  text: string;
  messageType: MessageType;
  attachmentId: string;
  attachmentUrl: string;
  attachmentName: string;
  attachmentMime: string;
  attachmentSize: number;
  platformContext: string;
  isPinned: boolean;
  pinnedAt: Date | null;
  pinnedBy: SenderRole | null;
  isEdited: boolean;
  editedAt: Date | null;
  createdAt: Date | null;
}

export interface WelcomeMessageItem {
  id: string;
  text: string;
  sortOrder: number;
  updatedAt?: Date | null;
}

export type AdminRole = 'owner' | 'admin';
export type AdminStatus = 'active' | 'disabled';

export interface AdminPermissions {
  manageChat: boolean;
  managePlatforms: boolean;
}

export interface AdminAccountRecord {
  id: string;
  email: string;
  displayName: string;
  role: 'admin';
  status: AdminStatus;
  permissions: AdminPermissions;
  createdByEmail: string;
  createdByName?: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface AdminSession {
  role: AdminRole;
  email: string;
  displayName: string;
  permissions: AdminPermissions & {
    manageAdmins: boolean;
  };
}

export type InstallPlatform = 'android' | 'ios' | 'windows' | 'mac' | 'other';
export type InstallEligibilityRule = 'first_time_installed_pwa' | 'first_time_any';

export interface HubPublicConfig {
  id: 'public_config';
  playerInstallPopupEnabled: boolean;
  adminInstallPopupEnabled: boolean;
  installBonusEnabled: boolean;
  installBonusPercentage: number;
  installBonusEligibilityRule: InstallEligibilityRule;
  installBonusTerms: string;
  installBonusWageringTerms: string;
  standardCashoutTimeText: string;
  bonusCashoutTimeText: string;
  facebookPageUrl: string;
  instagramProfileUrl: string;
  facebookMessengerUrl: string;
  instagramDmUrl: string;
  updatedByEmail: string;
  updatedAt: Date | null;
}

export interface InstallStatsRecord {
  id: 'install_stats';
  totalPlayerInstalls: number;
  totalAdminInstalls: number;
  androidCount: number;
  iosCount: number;
  windowsCount: number;
  macCount: number;
  otherCount: number;
  updatedAt: Date | null;
}

export interface InstallEventRecord {
  id: string;
  role: 'player' | 'admin';
  platform: InstallPlatform;
  browser: string;
  isStandalone: boolean;
  playerId: string;
  deviceLabel: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export type BonusClaimStatus = 'claimed' | 'credited' | 'revoked';

export interface BonusClaimRecord {
  id: string;
  playerId: string;
  displayName: string;
  bonusPercentage: number;
  bonusTitle: string;
  status: BonusClaimStatus;
  eligibilityRule: InstallEligibilityRule;
  deviceId: string;
  platform: InstallPlatform;
  browser: string;
  isStandalone: boolean;
  termsSnapshot: string;
  wageringSnapshot: string;
  adminNote: string;
  claimedAt: Date | null;
  updatedAt: Date | null;
}

export type CashoutStatus = 'pending' | 'processing' | 'approved' | 'rejected' | 'completed';

export interface CashoutHistoryEntry {
  status: CashoutStatus;
  note: string;
  timestamp: string;
  updatedBy: string;
}

export interface CashoutRequestRecord {
  id: string;
  playerId: string;
  displayName: string;
  amount: number;
  platformName: string;
  payoutMethod: string;
  accountHandle: string;
  status: CashoutStatus;
  isPaid: boolean;
  qualifiesForFastBonusCashout: boolean;
  estimatedProcessingText: string;
  adminNote: string;
  statusHistory: CashoutHistoryEntry[];
  createdAt: Date | null;
  updatedAt: Date | null;
}

export { CENTRAL_PLATFORM_CONFIG as INITIAL_PLATFORMS } from './config/platforms';

