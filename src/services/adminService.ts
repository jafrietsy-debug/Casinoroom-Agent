import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../firebase';
import { AdminAccountRecord, AdminPermissions, AdminSession, AdminStatus } from '../types';

const ADMINS_COL = 'admins';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  return null;
}

/**
 * Deterministic email-derived document key matching Firestore rules:
 * `email.lower().replace('[^a-z0-9_-]', '_')`
 */
export function normalizeAdminEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeAdminEmailKey(email: string): string {
  return normalizeAdminEmail(email).replace(/[^a-z0-9_-]/g, '_');
}

export function isValidEmailAddress(email: string): boolean {
  const normalized = normalizeAdminEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) && normalized.length <= 200;
}

function mapAdminDoc(id: string, raw: Record<string, unknown>): AdminAccountRecord {
  const rawPerms = (raw.permissions as Record<string, unknown> | undefined) || {};
  return {
    id,
    email: String(raw.email || ''),
    displayName: String(raw.displayName || 'Admin'),
    role: 'admin',
    status: raw.status === 'disabled' ? 'disabled' : 'active',
    permissions: {
      manageChat: Boolean(rawPerms.manageChat),
      managePlatforms: Boolean(rawPerms.managePlatforms),
    },
    createdByEmail: String(raw.createdByEmail || ''),
    createdByName: typeof raw.createdByName === 'string' ? raw.createdByName : undefined,
    createdAt: toDate(raw.createdAt),
    updatedAt: toDate(raw.updatedAt),
  };
}

/**
 * Resolves the signed-in user's server-backed Admin RBAC session.
 * Returns null if the user is not the Owner or an active Owner-created Admin.
 */
export async function resolveAdminSession(user: User | null): Promise<AdminSession | null> {
  if (!user || !user.emailVerified || !user.email) {
    return null;
  }

  const normalizedEmail = normalizeAdminEmail(user.email);
  if (normalizedEmail === normalizeAdminEmail(ADMIN_EMAIL)) {
    return {
      role: 'owner',
      email: normalizedEmail,
      displayName: user.displayName || 'MILON Owner',
      permissions: {
        manageChat: true,
        managePlatforms: true,
        manageAdmins: true,
      },
    };
  }

  const adminKey = normalizeAdminEmailKey(normalizedEmail);
  if (adminKey.length < 3 || adminKey.length > 128) {
    return null;
  }

  try {
    const snap = await getDoc(doc(db, ADMINS_COL, adminKey));
    if (!snap.exists()) {
      return null;
    }

    const record = mapAdminDoc(snap.id, snap.data() as Record<string, unknown>);
    if (
      record.role !== 'admin' ||
      record.status !== 'active' ||
      normalizeAdminEmail(record.email) !== normalizedEmail
    ) {
      return null;
    }

    return {
      role: 'admin',
      email: normalizedEmail,
      displayName: record.displayName || user.displayName || normalizedEmail,
      permissions: {
        manageChat: record.permissions.manageChat,
        managePlatforms: record.permissions.managePlatforms,
        manageAdmins: false,
      },
    };
  } catch {
    return null;
  }
}

export function subscribeAdminAccounts(
  onData: (admins: AdminAccountRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const q = query(collection(db, ADMINS_COL), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((docSnap) =>
        mapAdminDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
      );
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export function subscribeAdminsCreatedBy(
  creatorEmail: string,
  onData: (admins: AdminAccountRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const normalized = normalizeAdminEmail(creatorEmail);
  const q = query(
    collection(db, ADMINS_COL),
    where('createdByEmail', '==', normalized),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((docSnap) => mapAdminDoc(docSnap.id, docSnap.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export async function createOrUpdateAdminAccount(input: {
  email: string;
  displayName: string;
  permissions: AdminPermissions;
  status: AdminStatus;
  ownerEmail: string;
  ownerName?: string;
}): Promise<void> {
  const email = normalizeAdminEmail(input.email);
  if (!isValidEmailAddress(email)) {
    throw new Error('Please enter a valid Google email address.');
  }
  if (email === normalizeAdminEmail(ADMIN_EMAIL)) {
    throw new Error('The Owner account already has permanent full privileges.');
  }

  const displayName = input.displayName.trim();
  if (!displayName || displayName.length > 60) {
    throw new Error('Admin display name must be between 1 and 60 characters.');
  }

  if (!input.permissions.manageChat && !input.permissions.managePlatforms) {
    throw new Error('Assign at least one permission (Live Chat or Platforms).');
  }

  const adminKey = normalizeAdminEmailKey(email);
  const adminRef = doc(db, ADMINS_COL, adminKey);

  try {
    const existing = await getDoc(adminRef);
    if (existing.exists()) {
      await updateDoc(adminRef, {
        displayName,
        status: input.status,
        permissions: {
          manageChat: Boolean(input.permissions.manageChat),
          managePlatforms: Boolean(input.permissions.managePlatforms),
        },
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(adminRef, {
        id: adminKey,
        email,
        displayName,
        role: 'admin',
        status: input.status,
        permissions: {
          manageChat: Boolean(input.permissions.manageChat),
          managePlatforms: Boolean(input.permissions.managePlatforms),
        },
        createdByEmail: normalizeAdminEmail(input.ownerEmail),
        createdByName: (input.ownerName || 'Owner').trim().slice(0, 60),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${ADMINS_COL}/${adminKey}`);
  }
}

export async function createDelegatedAdminAccount(input: {
  email: string;
  displayName: string;
  permissions: AdminPermissions;
  creatorEmail: string;
  creatorName: string;
}): Promise<void> {
  const email = normalizeAdminEmail(input.email);
  if (!isValidEmailAddress(email)) {
    throw new Error('Please enter a valid Google email address.');
  }
  if (email === normalizeAdminEmail(ADMIN_EMAIL)) {
    throw new Error('The Main Admin account cannot be modified or added again.');
  }

  const displayName = input.displayName.trim();
  if (!displayName || displayName.length > 60) {
    throw new Error('Admin display name must be between 1 and 60 characters.');
  }

  if (!input.permissions.manageChat && !input.permissions.managePlatforms) {
    throw new Error('Assign at least one permission (Live Chat or Platforms).');
  }

  const adminKey = normalizeAdminEmailKey(email);
  const adminRef = doc(db, ADMINS_COL, adminKey);

  try {
    await setDoc(adminRef, {
      id: adminKey,
      email,
      displayName,
      role: 'admin',
      status: 'active',
      permissions: {
        manageChat: Boolean(input.permissions.manageChat),
        managePlatforms: Boolean(input.permissions.managePlatforms),
      },
      createdByEmail: normalizeAdminEmail(input.creatorEmail),
      createdByName: input.creatorName.trim().slice(0, 60) || normalizeAdminEmail(input.creatorEmail),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `${ADMINS_COL}/${adminKey}`);
  }
}

export async function deleteAdminAccount(adminId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, ADMINS_COL, adminId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${ADMINS_COL}/${adminId}`);
  }
}
