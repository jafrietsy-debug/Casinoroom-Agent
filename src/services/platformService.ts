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
import { CENTRAL_PLATFORM_BY_ID, CENTRAL_PLATFORM_CONFIG } from '../config/platforms';
import { resolveBrandAssetUrl } from '../components/BrandAssets';
import { PlatformItem } from '../types';

export function sanitizeExternalUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function launchExternalUrl(rawUrl: string): boolean {
  const safeUrl = sanitizeExternalUrl(rawUrl);
  if (!safeUrl) return false;
  const anchor = document.createElement('a');
  anchor.href = safeUrl;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  return true;
}

export function subscribePlatforms(
  onData: (platforms: PlatformItem[], isSeededInFirestore: boolean) => void,
  onError?: (err: Error) => void,
): () => void {
  const path = 'platforms';
  const q = query(collection(db, path), orderBy('sortOrder', 'asc'), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      if (snapshot.empty) {
        onData(CENTRAL_PLATFORM_CONFIG, false);
        return;
      }
      const list: PlatformItem[] = snapshot.docs.map((d) => {
        const raw = d.data();
        const cleanId = String(raw.id || d.id);
        const centralDefault = CENTRAL_PLATFORM_BY_ID[cleanId];
        const rawName = String(raw.name || '');
        const normalizedName =
          cleanId === 'orion-star' && rawName === 'Orion Star'
            ? 'Orion Stars'
            : rawName || centralDefault?.name || '';
        const rawWebUrl = String(raw.webUrl || '');
        const rawDownloadUrl = String(raw.downloadUrl || '');

        return {
          id: cleanId,
          name: normalizedName,
          description: String(raw.description || centralDefault?.description || ''),
          logoKey: String(raw.logoKey || centralDefault?.logoKey || 'custom'),
          logoUrl: resolveBrandAssetUrl(String(raw.logoUrl || centralDefault?.logoUrl || '')),
          webUrl:
            rawWebUrl || (!rawDownloadUrl ? centralDefault?.webUrl || '' : ''),
          downloadUrl:
            rawDownloadUrl || (!rawWebUrl ? centralDefault?.downloadUrl || '' : ''),
          availability: (raw.availability as PlatformItem['availability']) || 'online',
          accentColor: (raw.accentColor as PlatformItem['accentColor']) || 'gold',
          sortOrder: Number(raw.sortOrder ?? 10),
          updatedAt: raw.updatedAt instanceof Timestamp ? raw.updatedAt.toDate() : null,
        };
      });
      const existingIds = new Set(list.map((item) => item.id));
      const missingDefaults = CENTRAL_PLATFORM_CONFIG.filter(
        (item) => !existingIds.has(item.id),
      );
      const merged =
        missingDefaults.length > 0
          ? [...list, ...missingDefaults].sort((a, b) => a.sortOrder - b.sortOrder)
          : list;
      onData(merged, true);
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

export async function savePlatform(platform: Omit<PlatformItem, 'updatedAt'>): Promise<void> {
  const cleanId = platform.id.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  if (!cleanId) throw new Error('Invalid platform ID');

  const safeWeb = sanitizeExternalUrl(platform.webUrl);
  const safeDownload = sanitizeExternalUrl(platform.downloadUrl);
  const trimmedLogo = resolveBrandAssetUrl(platform.logoUrl);
  const safeLogo =
    /^att_[a-zA-Z0-9]{18,48}$/.test(trimmedLogo) ||
    /^\/assets\/aistudio\/[a-zA-Z0-9_\-.]+$/.test(trimmedLogo)
      ? trimmedLogo
      : sanitizeExternalUrl(trimmedLogo);

  const path = `platforms/${cleanId}`;
  try {
    await setDoc(doc(db, 'platforms', cleanId), {
      id: cleanId,
      name: platform.name.trim().slice(0, 80),
      description: platform.description.trim().slice(0, 400),
      logoKey: platform.logoKey.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || 'custom',
      logoUrl: safeLogo,
      webUrl: safeWeb,
      downloadUrl: safeDownload,
      availability: platform.availability,
      accentColor: platform.accentColor,
      sortOrder: Math.max(0, Math.min(1000, Math.round(Number(platform.sortOrder) || 0))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePlatform(platformId: string): Promise<void> {
  const path = `platforms/${platformId}`;
  try {
    await deleteDoc(doc(db, 'platforms', platformId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function initializeDefaultPlatformsInFirestore(): Promise<void> {
  const batch = writeBatch(db);
  for (const item of CENTRAL_PLATFORM_CONFIG) {
    const ref = doc(db, 'platforms', item.id);
    batch.set(ref, {
      ...item,
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platforms');
  }
}
