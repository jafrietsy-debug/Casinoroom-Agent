import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AdminReplyMeta,
  ChatMessageRecord,
  ConversationRecord,
  MessageType,
  PlayerNotificationStatus,
  SenderRole,
} from '../types';
import { deletePlayerAttachments, deleteSingleAttachment } from './attachmentService';
import { getDeviceLabel, getPlayerDisplayName } from './playerIdentity';
import {
  triggerAdminPushForPlayerMessage,
  triggerPlayerPushForAdminReply,
} from './pushNotificationService';

const ensureInFlight = new Map<string, Promise<void>>();
const countrySyncAttempted = new Set<string>();

export async function syncPlayerCountry(playerId: string): Promise<void> {
  if (typeof fetch === 'undefined' || !playerId) return;
  if (countrySyncAttempted.has(playerId)) return;
  countrySyncAttempted.add(playerId);
  try {
    await fetch('/api/geo/player-country', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId }),
    });
  } catch {
    // Non-fatal background country detection
  }
}

function makeId(prefix: string): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(14);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => chars[b % chars.length]).join('')}`;
}

function toDate(val: unknown): Date | null {
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  return null;
}

function mapConversation(raw: Record<string, unknown>, id: string): ConversationRecord {
  return {
    playerId: String(raw.playerId || id),
    displayName: String(raw.displayName || getPlayerDisplayName(id)),
    deviceLabel: String(raw.deviceLabel || 'Web Browser'),
    isOnline: Boolean(raw.isOnline),
    lastSeen: toDate(raw.lastSeen),
    lastMessagePreview: String(raw.lastMessagePreview || ''),
    lastMessageAt: toDate(raw.lastMessageAt),
    lastMessageSender: (raw.lastMessageSender as ConversationRecord['lastMessageSender']) || 'system',
    unreadByAdmin: Number(raw.unreadByAdmin || 0),
    unreadByPlayer: Number(raw.unreadByPlayer || 0),
    adminLastReadAt: toDate(raw.adminLastReadAt),
    playerLastReadAt: toDate(raw.playerLastReadAt),
    status: (raw.status as ConversationRecord['status']) || 'active',
    isPinned: Boolean(raw.isPinned),
    pinnedAt: toDate(raw.pinnedAt),
    isDeleted: Boolean(raw.isDeleted),
    deletedAt: toDate(raw.deletedAt),
    appInstalled: raw.appInstalled === true,
    notificationStatus:
      raw.notificationStatus === 'on' || raw.notificationStatus === 'blocked'
        ? raw.notificationStatus
        : 'off',
    countryCode:
      typeof raw.countryCode === 'string' && /^[A-Z]{2}$/.test(raw.countryCode)
        ? raw.countryCode
        : undefined,
    countryName:
      typeof raw.countryName === 'string' && raw.countryName.trim()
        ? raw.countryName.trim().slice(0, 80)
        : undefined,
    createdAt: toDate(raw.createdAt),
    updatedAt: toDate(raw.updatedAt),
  };
}

function mapMessage(raw: Record<string, unknown>, id: string): ChatMessageRecord {
  const pinnedByRaw = raw.pinnedBy;
  const pinnedBy: SenderRole | null =
    pinnedByRaw === 'admin' || pinnedByRaw === 'player' ? pinnedByRaw : null;
  return {
    id: String(raw.id || id),
    playerId: String(raw.playerId || ''),
    sender: (raw.sender as ChatMessageRecord['sender']) || 'player',
    text: String(raw.text || ''),
    messageType: (raw.messageType as MessageType) || 'text',
    attachmentId: String(raw.attachmentId || ''),
    attachmentUrl: String(raw.attachmentUrl || ''),
    attachmentName: String(raw.attachmentName || ''),
    attachmentMime: String(raw.attachmentMime || ''),
    attachmentSize: Number(raw.attachmentSize || 0),
    platformContext: String(raw.platformContext || ''),
    isPinned: Boolean(raw.isPinned),
    pinnedAt: toDate(raw.pinnedAt),
    pinnedBy,
    isEdited: Boolean(raw.isEdited),
    editedAt: toDate(raw.editedAt),
    createdAt: toDate(raw.createdAt),
  };
}

export function ensurePlayerConversation(playerId: string): Promise<void> {
  const existingPromise = ensureInFlight.get(playerId);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const convRef = doc(db, 'conversations', playerId);
    try {
      const snap = await getDoc(convRef);
      if (!snap.exists()) {
        await setDoc(convRef, {
          playerId,
          displayName: getPlayerDisplayName(playerId),
          deviceLabel: getDeviceLabel(),
          isOnline: true,
          lastSeen: serverTimestamp(),
          lastMessagePreview: 'Connected to MILON Support',
          lastMessageAt: serverTimestamp(),
          lastMessageSender: 'system',
          unreadByAdmin: 0,
          unreadByPlayer: 0,
          adminLastReadAt: serverTimestamp(),
          playerLastReadAt: serverTimestamp(),
          status: 'active',
          isPinned: false,
          pinnedAt: null,
          isDeleted: false,
          deletedAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(convRef, {
          isOnline: true,
          lastSeen: serverTimestamp(),
          updatedAt: serverTimestamp(),
          deviceLabel: getDeviceLabel(),
        });
      }
      void syncPlayerCountry(playerId);
    } catch (error) {
      console.warn('Could not sync initial player conversation:', error);
    } finally {
      ensureInFlight.delete(playerId);
    }
  })();

  ensureInFlight.set(playerId, task);
  return task;
}

export async function updatePlayerPresence(playerId: string, isOnline: boolean): Promise<void> {
  const convRef = doc(db, 'conversations', playerId);
  try {
    const snap = await getDoc(convRef);
    if (!snap.exists()) {
      return;
    }
    await updateDoc(convRef, {
      isOnline,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
      deviceLabel: getDeviceLabel(),
    });
  } catch {
    // Non-fatal on unload/network loss
  }
}

export async function syncPlayerDeviceStatus(
  playerId: string,
  status: {
    appInstalled?: boolean;
    notificationStatus?: PlayerNotificationStatus;
  },
): Promise<void> {
  const convRef = doc(db, 'conversations', playerId);
  try {
    const snap = await getDoc(convRef);
    if (!snap.exists()) return;
    const data = snap.data();
    const update: Record<string, unknown> = {};
    if (typeof status.appInstalled === 'boolean' && data.appInstalled !== status.appInstalled) {
      update.appInstalled = status.appInstalled;
    }
    if (
      status.notificationStatus &&
      data.notificationStatus !== status.notificationStatus
    ) {
      update.notificationStatus = status.notificationStatus;
    }
    if (Object.keys(update).length === 0) return;
    update.updatedAt = serverTimestamp();
    await updateDoc(convRef, update);
  } catch {
    // Non-fatal background device flag sync
  }
}

/**
 * Sends a keepalive Firestore REST :commit update so tab/browser close
 * reliably sets isOnline=false and lastSeen=REQUEST_TIME even as the page unloads.
 */
export function sendOfflinePresenceBeacon(playerId: string): void {
  if (typeof fetch === 'undefined') return;
  const { projectId, firestoreDatabaseId, apiKey } = firebaseConfig;
  if (!projectId || !firestoreDatabaseId || !apiKey) return;

  const docName = `projects/${projectId}/databases/${firestoreDatabaseId}/documents/conversations/${playerId}`;
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents:commit?key=${encodeURIComponent(apiKey)}`;

  try {
    void fetch(url, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields: {
                isOnline: { booleanValue: false },
              },
            },
            updateMask: {
              fieldPaths: ['isOnline', 'lastSeen', 'updatedAt'],
            },
            updateTransforms: [
              { fieldPath: 'lastSeen', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ],
      }),
    });
  } catch {
    // Ignore keepalive transport errors on unload
  }
}

/**
 * Calibrates Admin client clock against Firestore server REQUEST_TIME
 * so clock skew between devices never causes false Offline status.
 */
export async function syncServerClockOffset(uid: string): Promise<number> {
  try {
    const ref = doc(db, 'clock_sync', uid);
    await setDoc(ref, { ts: serverTimestamp() });
    const snap = await getDoc(ref);
    const serverTs = snap.data()?.ts;
    if (serverTs instanceof Timestamp) {
      return serverTs.toMillis() - Date.now();
    }
  } catch {
    // Fallback to zero offset if offline
  }
  return 0;
}

export function subscribePlayerConversation(
  playerId: string,
  onData: (conv: ConversationRecord | null) => void,
): () => void {
  const convRef = doc(db, 'conversations', playerId);
  return onSnapshot(
    convRef,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapConversation(snap.data({ serverTimestamps: 'estimate' }), snap.id));
    },
    (error) => {
      console.error('Player conversation listener error:', error);
    },
  );
}

export function subscribeMessages(
  playerId: string,
  onData: (messages: ChatMessageRecord[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const path = `conversations/${playerId}/messages`;
  // Include where('playerId', '==', playerId) so Firestore list rules
  // (resource.data.playerId == playerId) authorize player subscriptions cleanly.
  const q = query(
    collection(db, 'conversations', playerId, 'messages'),
    where('playerId', '==', playerId),
    orderBy('createdAt', 'desc'),
    limit(150),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapMessage(d.data({ serverTimestamps: 'estimate' }), d.id))
        .reverse();
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        console.error(wrapped);
      }
    },
  );
}

export function subscribeMessageMeta(
  playerId: string,
  onData: (metaByMessageId: Map<string, AdminReplyMeta>) => void,
): () => void {
  const q = query(
    collection(db, 'conversations', playerId, 'message_meta'),
    orderBy('createdAt', 'desc'),
    limit(150),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const map = new Map<string, AdminReplyMeta>();
      for (const d of snapshot.docs) {
        const raw = d.data({ serverTimestamps: 'estimate' });
        const id = String(raw.id || d.id);
        map.set(id, {
          id,
          playerId: String(raw.playerId || playerId),
          adminName: String(raw.adminName || ''),
          adminEmail: String(raw.adminEmail || ''),
          createdAt: toDate(raw.createdAt),
        });
      }
      onData(map);
    },
    (error) => {
      console.warn('Could not subscribe to admin reply metadata:', error);
    },
  );
}

export function subscribeAllConversations(
  onData: (conversations: ConversationRecord[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const path = 'conversations';
  const q = query(collection(db, 'conversations'), orderBy('lastMessageAt', 'desc'), limit(250));

  return onSnapshot(
    q,
    (snapshot) => {
      const seen = new Set<string>();
      const list: ConversationRecord[] = [];
      for (const d of snapshot.docs) {
        const mapped = mapConversation(d.data({ serverTimestamps: 'estimate' }), d.id);
        if (!mapped.playerId || seen.has(mapped.playerId)) continue;
        seen.add(mapped.playerId);
        list.push(mapped);
      }
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        console.error(wrapped);
      }
    },
  );
}

export interface SendMessagePayload {
  text: string;
  messageType?: MessageType;
  attachmentId?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentMime?: string;
  attachmentSize?: number;
  platformContext?: string;
  displayName?: string;
}

function buildPreview(payload: SendMessagePayload): string {
  const cleanText = payload.text.trim();
  if (cleanText) return cleanText.slice(0, 180);
  if (payload.messageType === 'image') {
    return `Sent an image: ${payload.attachmentName || 'Screenshot'}`.slice(0, 180);
  }
  if (payload.attachmentName) return `Sent file: ${payload.attachmentName}`.slice(0, 180);
  return 'New message';
}

export async function sendPlayerMessage(
  playerId: string,
  payload: SendMessagePayload,
  onOptimistic?: (msg: ChatMessageRecord) => void,
): Promise<string> {
  const convRef = doc(db, 'conversations', playerId);
  const msgId = makeId('msg');
  const msgRef = doc(db, 'conversations', playerId, 'messages', msgId);
  const preview = buildPreview(payload);

  const detectedType: MessageType =
    payload.messageType || (/https?:\/\/\S+/i.test(payload.text) ? 'link' : 'text');

  const cleanText = payload.text.trim().slice(0, 4000);
  const cleanContext = (payload.platformContext || '').slice(0, 80);
  const cleanSize = Math.max(0, Math.round(payload.attachmentSize || 0));

  if (onOptimistic) {
    onOptimistic({
      id: msgId,
      playerId,
      sender: 'player',
      text: cleanText,
      messageType: detectedType,
      attachmentId: payload.attachmentId || '',
      attachmentUrl: payload.attachmentUrl || '',
      attachmentName: payload.attachmentName || '',
      attachmentMime: payload.attachmentMime || '',
      attachmentSize: cleanSize,
      platformContext: cleanContext,
      isPinned: false,
      pinnedAt: null,
      pinnedBy: null,
      isEdited: false,
      editedAt: null,
      createdAt: new Date(),
    });
  }

  try {
    const pendingEnsure = ensureInFlight.get(playerId);
    if (pendingEnsure) {
      await pendingEnsure;
    }

    const cleanDisplayName = payload.displayName?.trim().slice(0, 40) || '';
    const convSnap = await getDoc(convRef);
    const batch = writeBatch(db);

    if (!convSnap.exists()) {
      batch.set(convRef, {
        playerId,
        displayName: cleanDisplayName || getPlayerDisplayName(playerId),
        deviceLabel: getDeviceLabel(),
        isOnline: true,
        lastSeen: serverTimestamp(),
        lastMessagePreview: preview,
        lastMessageAt: serverTimestamp(),
        lastMessageSender: 'player',
        unreadByAdmin: 1,
        unreadByPlayer: 0,
        adminLastReadAt: serverTimestamp(),
        playerLastReadAt: serverTimestamp(),
        status: 'active',
        isPinned: false,
        pinnedAt: null,
        isDeleted: false,
        deletedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const convUpdate: Record<string, unknown> = {
        lastMessagePreview: preview,
        lastMessageAt: serverTimestamp(),
        lastMessageSender: 'player',
        unreadByAdmin: increment(1),
        isOnline: true,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanDisplayName) {
        convUpdate.displayName = cleanDisplayName;
      }
      batch.update(convRef, convUpdate);
    }

    batch.set(msgRef, {
      id: msgId,
      playerId,
      sender: 'player',
      text: cleanText,
      messageType: detectedType,
      attachmentId: payload.attachmentId || '',
      attachmentUrl: payload.attachmentUrl || '',
      attachmentName: payload.attachmentName || '',
      attachmentMime: payload.attachmentMime || '',
      attachmentSize: cleanSize,
      platformContext: cleanContext,
      isPinned: false,
      pinnedAt: null,
      pinnedBy: null,
      isEdited: false,
      editedAt: null,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    void triggerAdminPushForPlayerMessage(playerId, msgId);
    void triggerAiReplyForPlayerMessage(playerId, msgId);
    return msgId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${playerId}/messages/${msgId}`);
  }
}

async function triggerAiReplyForPlayerMessage(
  playerId: string,
  messageId: string,
): Promise<void> {
  try {
    await fetch('/api/chat/ai-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ playerId, messageId }),
    });
  } catch {
    // Non-blocking background AI reply trigger
  }
}

export async function sendAdminMessage(
  playerId: string,
  payload: SendMessagePayload,
  onOptimistic?: (msg: ChatMessageRecord) => void,
  adminMeta?: { displayName: string; email: string },
): Promise<string> {
  const convRef = doc(db, 'conversations', playerId);
  const msgId = makeId('msg');
  const msgRef = doc(db, 'conversations', playerId, 'messages', msgId);
  const metaRef = doc(db, 'conversations', playerId, 'message_meta', msgId);
  const preview = buildPreview(payload);

  const detectedType: MessageType =
    payload.messageType || (/https?:\/\/\S+/i.test(payload.text) ? 'link' : 'text');

  const cleanText = payload.text.trim().slice(0, 4000);
  const cleanContext = (payload.platformContext || '').slice(0, 80);
  const cleanSize = Math.max(0, Math.round(payload.attachmentSize || 0));

  if (onOptimistic) {
    onOptimistic({
      id: msgId,
      playerId,
      sender: 'admin',
      text: cleanText,
      messageType: detectedType,
      attachmentId: payload.attachmentId || '',
      attachmentUrl: payload.attachmentUrl || '',
      attachmentName: payload.attachmentName || '',
      attachmentMime: payload.attachmentMime || '',
      attachmentSize: cleanSize,
      platformContext: cleanContext,
      isPinned: false,
      pinnedAt: null,
      pinnedBy: null,
      isEdited: false,
      editedAt: null,
      createdAt: new Date(),
    });
  }

  try {
    const batch = writeBatch(db);
    batch.update(convRef, {
      lastMessagePreview: preview,
      lastMessageAt: serverTimestamp(),
      lastMessageSender: 'admin',
      unreadByPlayer: increment(1),
      unreadByAdmin: 0,
      adminLastReadAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(msgRef, {
      id: msgId,
      playerId,
      sender: 'admin',
      text: cleanText,
      messageType: detectedType,
      attachmentId: payload.attachmentId || '',
      attachmentUrl: payload.attachmentUrl || '',
      attachmentName: payload.attachmentName || '',
      attachmentMime: payload.attachmentMime || '',
      attachmentSize: cleanSize,
      platformContext: cleanContext,
      isPinned: false,
      pinnedAt: null,
      pinnedBy: null,
      isEdited: false,
      editedAt: null,
      createdAt: serverTimestamp(),
    });

    const cleanAdminEmail = adminMeta?.email?.trim().toLowerCase().slice(0, 200) || '';
    const cleanAdminName =
      adminMeta?.displayName?.trim().slice(0, 60) || cleanAdminEmail || '';
    if (cleanAdminEmail && cleanAdminName) {
      batch.set(metaRef, {
        id: msgId,
        playerId,
        adminName: cleanAdminName,
        adminEmail: cleanAdminEmail,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    void triggerPlayerPushForAdminReply(playerId, msgId);
    return msgId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${playerId}/messages/${msgId}`);
  }
}

export async function markPlayerRead(playerId: string): Promise<void> {
  const convRef = doc(db, 'conversations', playerId);
  try {
    const snap = await getDoc(convRef);
    if (!snap.exists()) return;
    if ((snap.data().unreadByPlayer || 0) === 0) return;
    await updateDoc(convRef, {
      unreadByPlayer: 0,
      playerLastReadAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal
  }
}

export async function markAdminRead(playerId: string): Promise<void> {
  const convRef = doc(db, 'conversations', playerId);
  try {
    await updateDoc(convRef, {
      unreadByAdmin: 0,
      adminLastReadAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${playerId}`);
  }
}

export async function setConversationPinned(playerId: string, isPinned: boolean): Promise<void> {
  const convRef = doc(db, 'conversations', playerId);
  try {
    await updateDoc(convRef, {
      isPinned,
      pinnedAt: isPinned ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${playerId}`);
  }
}

export async function moveConversationToTrash(playerId: string): Promise<void> {
  const convRef = doc(db, 'conversations', playerId);
  try {
    await updateDoc(convRef, {
      isDeleted: true,
      deletedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${playerId}`);
  }
}

export async function restoreConversationFromTrash(playerId: string): Promise<void> {
  const convRef = doc(db, 'conversations', playerId);
  try {
    await updateDoc(convRef, {
      isDeleted: false,
      deletedAt: null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${playerId}`);
  }
}

export async function moveConversationsToTrash(playerIds: string[]): Promise<number> {
  const uniqueIds = Array.from(new Set(playerIds.filter(Boolean)));
  if (uniqueIds.length === 0) return 0;
  try {
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const chunk = uniqueIds.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const playerId of chunk) {
        batch.update(doc(db, 'conversations', playerId), {
          isDeleted: true,
          deletedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return uniqueIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${uniqueIds[0]}`);
  }
}

export async function restoreConversationsFromTrash(playerIds: string[]): Promise<number> {
  const uniqueIds = Array.from(new Set(playerIds.filter(Boolean)));
  if (uniqueIds.length === 0) return 0;
  try {
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const chunk = uniqueIds.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const playerId of chunk) {
        batch.update(doc(db, 'conversations', playerId), {
          isDeleted: false,
          deletedAt: null,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return uniqueIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${uniqueIds[0]}`);
  }
}

export async function permanentlyDeleteConversation(playerId: string): Promise<void> {
  const messagesCol = collection(db, 'conversations', playerId, 'messages');
  try {
    const msgSnap = await getDocs(messagesCol);
    const attachmentIds: string[] = [];
    const attachmentUrls: string[] = [];

    msgSnap.docs.forEach((d) => {
      const data = d.data();
      if (typeof data.attachmentId === 'string' && data.attachmentId) {
        attachmentIds.push(data.attachmentId);
      }
      if (typeof data.attachmentUrl === 'string' && data.attachmentUrl) {
        attachmentUrls.push(data.attachmentUrl);
      }
    });

    // 1. Delete all stored attachments & Firebase Storage objects for this conversation
    await deletePlayerAttachments(playerId, attachmentIds, attachmentUrls);

    // 2. Batch-delete all chat messages in safe chunks
    const msgRefs = msgSnap.docs.map((d) => d.ref);
    for (let i = 0; i < msgRefs.length; i += 400) {
      const batch = writeBatch(db);
      msgRefs.slice(i, i + 400).forEach((r) => batch.delete(r));
      await batch.commit();
    }

    // 3. Delete the conversation document itself
    await deleteDoc(doc(db, 'conversations', playerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `conversations/${playerId}`);
  }
}

export async function permanentlyDeleteConversations(playerIds: string[]): Promise<number> {
  const uniqueIds = Array.from(new Set(playerIds.filter(Boolean)));
  let deletedCount = 0;
  for (const playerId of uniqueIds) {
    await permanentlyDeleteConversation(playerId);
    deletedCount += 1;
  }
  return deletedCount;
}

export async function toggleMessagePin(
  playerId: string,
  messageId: string,
  isPinned: boolean,
  role: SenderRole,
): Promise<void> {
  const msgRef = doc(db, 'conversations', playerId, 'messages', messageId);
  try {
    await updateDoc(msgRef, {
      isPinned,
      pinnedAt: isPinned ? serverTimestamp() : null,
      pinnedBy: isPinned ? role : null,
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `conversations/${playerId}/messages/${messageId}`,
    );
  }
}

async function syncLatestConversationPreview(playerId: string): Promise<void> {
  try {
    const latestQ = query(
      collection(db, 'conversations', playerId, 'messages'),
      where('playerId', '==', playerId),
      orderBy('createdAt', 'desc'),
      limit(1),
    );
    const snap = await getDocs(latestQ);
    const convRef = doc(db, 'conversations', playerId);
    if (snap.empty) {
      await updateDoc(convRef, {
        lastMessagePreview: 'No messages yet',
        lastMessageSender: 'system',
        updatedAt: serverTimestamp(),
      });
      return;
    }
    const latest = mapMessage(snap.docs[0].data(), snap.docs[0].id);
    const preview = buildPreview({
      text: latest.text,
      messageType: latest.messageType,
      attachmentName: latest.attachmentName,
    });
    await updateDoc(convRef, {
      lastMessagePreview: preview,
      lastMessageSender: latest.sender,
      lastMessageAt: latest.createdAt ? Timestamp.fromDate(latest.createdAt) : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if conversation was deleted or concurrent update occurred
  }
}

export async function editChatMessage(
  playerId: string,
  msg: ChatMessageRecord,
  newText: string,
): Promise<void> {
  const cleanText = newText.trim().slice(0, 4000);
  const hasAttachment = Boolean(msg.attachmentId || msg.attachmentUrl);
  if (!cleanText && !hasAttachment) {
    throw new Error('Message text cannot be empty.');
  }

  const nextType: MessageType =
    msg.messageType === 'image' || msg.messageType === 'file'
      ? msg.messageType
      : /https?:\/\/\S+/i.test(cleanText)
        ? 'link'
        : 'text';

  const msgRef = doc(db, 'conversations', playerId, 'messages', msg.id);
  try {
    await updateDoc(msgRef, {
      text: cleanText,
      messageType: nextType,
      isEdited: true,
      editedAt: serverTimestamp(),
    });
    await syncLatestConversationPreview(playerId);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `conversations/${playerId}/messages/${msg.id}`,
    );
  }
}

export async function deleteChatMessage(
  playerId: string,
  msg: ChatMessageRecord,
): Promise<void> {
  const msgRef = doc(db, 'conversations', playerId, 'messages', msg.id);
  try {
    await deleteDoc(msgRef);
    await deleteSingleAttachment(msg.attachmentId, msg.attachmentUrl);
    await syncLatestConversationPreview(playerId);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `conversations/${playerId}/messages/${msg.id}`,
    );
  }
}

export async function updatePlayerDisplayName(
  playerId: string,
  newDisplayName: string,
): Promise<void> {
  const cleanName = newDisplayName.trim().slice(0, 40);
  if (!cleanName) return;
  const convRef = doc(db, 'conversations', playerId);
  try {
    await updateDoc(convRef, {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${playerId}`);
  }
}


