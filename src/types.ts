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
  createdAt: Date | null;
  updatedAt: Date | null;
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

export { CENTRAL_PLATFORM_CONFIG as INITIAL_PLATFORMS } from './config/platforms';
