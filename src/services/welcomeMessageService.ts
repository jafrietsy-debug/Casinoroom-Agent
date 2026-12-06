import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { WelcomeMessageItem } from '../types';

export const DEFAULT_WELCOME_MESSAGES: WelcomeMessageItem[] = [
  {
    id: 'welcome_1',
    text: 'What is your name?',
    sortOrder: 1,
    updatedAt: null,
  },
  {
    id: 'welcome_2',
    text: 'Create my account for "[GAME NAME]"?',
    sortOrder: 2,
    updatedAt: null,
  },
  {
    id: 'welcome_3',
    text: 'How to deposit and Cashout?',
    sortOrder: 3,
    updatedAt: null,
  },
];

export function formatWelcomeMessageText(template: string, platformContext?: string): string {
  const gameName = platformContext?.trim() || 'your chosen game';
  return template.replace(/\[GAME NAME\]/gi, gameName);
}

export function subscribeWelcomeMessages(
  onData: (items: WelcomeMessageItem[], isSeededInFirestore: boolean) => void,
  onError?: (err: Error) => void,
): () => void {
  const q = query(
    collection(db, 'welcome_messages'),
    orderBy('sortOrder', 'asc'),
    limit(50),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      if (snapshot.empty) {
        onData(DEFAULT_WELCOME_MESSAGES, false);
        return;
      }

      const items: WelcomeMessageItem[] = snapshot.docs.map((d) => {
        const raw = d.data();
        const updatedAt = raw.updatedAt instanceof Timestamp ? raw.updatedAt.toDate() : null;
        return {
          id: String(raw.id || d.id),
          text: String(raw.text || ''),
          sortOrder: Number(raw.sortOrder ?? 0),
          updatedAt,
        };
      });
      onData(items, true);
    },
    (error) => {
      onData(DEFAULT_WELCOME_MESSAGES, false);
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'welcome_messages');
      } catch (wrapped) {
        console.error(wrapped);
      }
    },
  );
}

export async function initializeDefaultWelcomeMessagesInFirestore(): Promise<void> {
  const batch = writeBatch(db);
  for (const item of DEFAULT_WELCOME_MESSAGES) {
    batch.set(doc(db, 'welcome_messages', item.id), {
      id: item.id,
      text: item.text,
      sortOrder: item.sortOrder,
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'welcome_messages');
  }
}

export async function saveWelcomeMessage(
  item: Pick<WelcomeMessageItem, 'id' | 'text' | 'sortOrder'>,
  existingItemsIfUnseeded?: WelcomeMessageItem[],
): Promise<void> {
  const cleanId = item.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `welcome_${Date.now()}`;
  const cleanText = item.text.trim().slice(0, 400);
  if (!cleanText) {
    throw new Error('Welcome message text cannot be empty.');
  }

  try {
    if (existingItemsIfUnseeded && existingItemsIfUnseeded.length > 0) {
      const batch = writeBatch(db);
      const merged = existingItemsIfUnseeded.some((x) => x.id === cleanId)
        ? existingItemsIfUnseeded.map((x) =>
            x.id === cleanId ? { ...x, text: cleanText, sortOrder: item.sortOrder } : x,
          )
        : [...existingItemsIfUnseeded, { id: cleanId, text: cleanText, sortOrder: item.sortOrder }];

      merged.forEach((m, idx) => {
        batch.set(doc(db, 'welcome_messages', m.id), {
          id: m.id,
          text: m.text.trim().slice(0, 400),
          sortOrder: Number.isFinite(m.sortOrder) ? m.sortOrder : idx + 1,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      return;
    }

    await setDoc(doc(db, 'welcome_messages', cleanId), {
      id: cleanId,
      text: cleanText,
      sortOrder: Math.max(0, Math.min(1000, Math.round(item.sortOrder))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `welcome_messages/${cleanId}`);
  }
}

export async function deleteWelcomeMessage(
  id: string,
  remainingIfUnseeded?: WelcomeMessageItem[],
): Promise<void> {
  try {
    if (remainingIfUnseeded) {
      const batch = writeBatch(db);
      remainingIfUnseeded.forEach((m, idx) => {
        batch.set(doc(db, 'welcome_messages', m.id), {
          id: m.id,
          text: m.text.trim().slice(0, 400),
          sortOrder: idx + 1,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      return;
    }

    await deleteDoc(doc(db, 'welcome_messages', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `welcome_messages/${id}`);
  }
}

export async function reorderWelcomeMessages(orderedItems: WelcomeMessageItem[]): Promise<void> {
  const batch = writeBatch(db);
  orderedItems.forEach((item, idx) => {
    batch.set(doc(db, 'welcome_messages', item.id), {
      id: item.id,
      text: item.text.trim().slice(0, 400),
      sortOrder: idx + 1,
      updatedAt: serverTimestamp(),
    });
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'welcome_messages');
  }
}
