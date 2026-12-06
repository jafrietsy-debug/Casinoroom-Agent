import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, listAll, ref, uploadBytes } from 'firebase/storage';
import { db, handleFirestoreError, OperationType, storage } from '../firebase';

export const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
]);

export const MAX_RAW_FILE_BYTES = 8 * 1024 * 1024; // 8MB before compression
export const MAX_STORED_BYTES = 4 * 1024 * 1024; // 4MB max stored

const attachmentCache = new Map<string, string>();

function randomToken(length = 22): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

async function compressImageIfNeeded(file: File): Promise<{ blob: Blob; mimeType: string; fileName: string }> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') {
    return { blob: file, mimeType: file.type, fileName: file.name };
  }

  // Compress images larger than 450KB or resize massive screenshots cleanly
  if (file.size <= 450 * 1024) {
    return { blob: file, mimeType: file.type, fileName: file.name };
  }

  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 1600;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ blob: file, mimeType: file.type, fileName: file.name });
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (out) => {
          if (out && out.size < file.size) {
            resolve({
              blob: out,
              mimeType: 'image/webp',
              fileName: file.name.replace(/\.[^.]+$/, '.webp'),
            });
          } else {
            resolve({ blob: file, mimeType: file.type, fileName: file.name });
          }
        },
        'image/webp',
        0.84,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ blob: file, mimeType: file.type, fileName: file.name });
    };
    img.src = url;
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file bytes'));
    reader.readAsDataURL(blob);
  });
}

export interface UploadedAttachmentResult {
  attachmentId: string;
  attachmentUrl: string;
  attachmentName: string;
  attachmentMime: string;
  attachmentSize: number;
}

export async function uploadChatAttachment(
  file: File,
  playerId: string,
  uploaderRole: 'player' | 'admin',
): Promise<UploadedAttachmentResult> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Unsupported file type. Allowed: PNG, JPG, WEBP, GIF, PDF, TXT, or ZIP.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('File exceeds 8 MB maximum upload size.');
  }

  const { blob, mimeType, fileName } = await compressImageIfNeeded(file);
  if (blob.size > MAX_STORED_BYTES) {
    throw new Error('Processed file exceeds 4 MB limit. Please upload a smaller file.');
  }

  const sanitizedName = fileName.replace(/[^\w.\-() ]+/g, '_').slice(0, 200) || 'attachment';
  const attachmentId = `att_${randomToken(22)}`;

  // 1. Attempt Firebase Storage first when available
  try {
    const storagePath = `milon_uploads/${playerId}/${attachmentId}_${sanitizedName}`;
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, blob, { contentType: mimeType });
    const downloadUrl = await getDownloadURL(storageRef);
    return {
      attachmentId,
      attachmentUrl: downloadUrl,
      attachmentName: sanitizedName,
      attachmentMime: mimeType,
      attachmentSize: blob.size,
    };
  } catch {
    // Firebase Storage bucket rules may not be open for anonymous players; fall back to bounded Firestore attachment chunks
  }

  // 2. Fallback: Bounded chunked attachment stored permanently in Firestore
  const base64 = await blobToBase64(blob);
  const chunkSize = 520_000;
  const chunks: string[] = [];
  for (let i = 0; i < base64.length; i += chunkSize) {
    chunks.push(base64.slice(i, i + chunkSize));
  }
  if (chunks.length === 0 || chunks.length > 11) {
    throw new Error('Attachment size could not be chunked safely.');
  }

  const headerRef = doc(db, 'chat_attachments', attachmentId);
  const batch = writeBatch(db);
  batch.set(headerRef, {
    id: attachmentId,
    playerId,
    fileName: sanitizedName,
    mimeType,
    sizeBytes: blob.size,
    chunkCount: chunks.length,
    uploaderRole,
    createdAt: serverTimestamp(),
  });

  chunks.forEach((chunkData, idx) => {
    const chunkRef = doc(db, 'chat_attachments', attachmentId, 'chunks', String(idx));
    batch.set(chunkRef, {
      index: idx,
      data: chunkData,
    });
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chat_attachments/${attachmentId}`);
  }

  const dataUrl = `data:${mimeType};base64,${base64}`;
  attachmentCache.set(attachmentId, dataUrl);

  return {
    attachmentId,
    attachmentUrl: '',
    attachmentName: sanitizedName,
    attachmentMime: mimeType,
    attachmentSize: blob.size,
  };
}

export async function resolveAttachmentDataUrl(
  attachmentId: string,
  attachmentUrl?: string,
): Promise<string | null> {
  if (attachmentUrl && /^https?:\/\//i.test(attachmentUrl)) {
    return attachmentUrl;
  }
  if (!attachmentId) return null;

  const cached = attachmentCache.get(attachmentId);
  if (cached) return cached;

  try {
    const headerSnap = await getDoc(doc(db, 'chat_attachments', attachmentId));
    if (!headerSnap.exists()) return null;
    const header = headerSnap.data() as { mimeType: string };

    const chunksSnap = await getDocs(
      query(collection(db, 'chat_attachments', attachmentId, 'chunks'), orderBy('index', 'asc')),
    );
    const base64 = chunksSnap.docs.map((d) => String(d.data().data || '')).join('');
    if (!base64) return null;

    const dataUrl = `data:${header.mimeType || 'application/octet-stream'};base64,${base64}`;
    attachmentCache.set(attachmentId, dataUrl);
    return dataUrl;
  } catch (err) {
    console.error('Unable to resolve attachment:', err);
    return null;
  }
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function deletePlayerAttachments(
  playerId: string,
  referencedAttachmentIds: string[] = [],
  referencedUrls: string[] = [],
): Promise<void> {
  // 1. Delete any Firebase Storage files stored under milon_uploads/{playerId} or referenced URLs
  try {
    const folderRef = ref(storage, `milon_uploads/${playerId}`);
    const listing = await listAll(folderRef);
    await Promise.allSettled(listing.items.map((item) => deleteObject(item)));
  } catch {
    // Ignore if Storage bucket is unused/empty or rules forbid listing
  }

  for (const url of referencedUrls) {
    if (!url || !url.includes('firebasestorage')) continue;
    try {
      await deleteObject(ref(storage, url));
    } catch {
      // Ignore already-deleted or external URLs
    }
  }

  // 2. Gather all Firestore chat_attachments records tied to this player
  const attachmentIds = new Set<string>(
    referencedAttachmentIds.filter((id) => /^att_[a-zA-Z0-9]{18,48}$/.test(id)),
  );

  try {
    const q = query(collection(db, 'chat_attachments'), where('playerId', '==', playerId));
    const snap = await getDocs(q);
    snap.docs.forEach((d) => attachmentIds.add(d.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `chat_attachments?playerId=${playerId}`);
  }

  // 3. Delete all chunks first, then delete each attachment header doc in safe batches
  for (const attId of attachmentIds) {
    try {
      const chunksSnap = await getDocs(collection(db, 'chat_attachments', attId, 'chunks'));
      const refsToDelete = chunksSnap.docs.map((d) => d.ref);
      for (let i = 0; i < refsToDelete.length; i += 400) {
        const batch = writeBatch(db);
        refsToDelete.slice(i, i + 400).forEach((r) => batch.delete(r));
        await batch.commit();
      }
      const headerBatch = writeBatch(db);
      headerBatch.delete(doc(db, 'chat_attachments', attId));
      await headerBatch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `chat_attachments/${attId}`);
    }
  }
}

export async function deleteSingleAttachment(
  attachmentId?: string,
  attachmentUrl?: string,
): Promise<void> {
  if (attachmentUrl && attachmentUrl.includes('firebasestorage')) {
    try {
      await deleteObject(ref(storage, attachmentUrl));
    } catch {
      // Ignore if already removed or inaccessible
    }
  }

  if (attachmentId && /^att_[a-zA-Z0-9]{18,48}$/.test(attachmentId)) {
    try {
      const chunksSnap = await getDocs(collection(db, 'chat_attachments', attachmentId, 'chunks'));
      const refsToDelete = chunksSnap.docs.map((d) => d.ref);
      for (let i = 0; i < refsToDelete.length; i += 400) {
        const batch = writeBatch(db);
        refsToDelete.slice(i, i + 400).forEach((r) => batch.delete(r));
        await batch.commit();
      }
      const headerBatch = writeBatch(db);
      headerBatch.delete(doc(db, 'chat_attachments', attachmentId));
      await headerBatch.commit();
    } catch {
      // Non-fatal if attachment record already removed
    }
  }
}


