import { supabase } from '../lib/supabase';
import {
  deleteDriveFile,
  fetchDriveFileBlob,
  getDriveToken,
  refreshDriveTokenFromServer,
  uploadFileToGoogleDrive,
} from './googleDriveService';
import type { ItemType, SavedItem } from '../types/pinora';

const IDB_NAME = 'pinora_media_store_v1';
const IDB_STORE = 'blobs';
export const MEDIA_BUCKET = 'pinora-media';
export const MAX_SUPABASE_FILE_SIZE_MB = 48;

// ============================================================================
// INDEXEDDB LOCAL BLOB STORAGE (Handles large videos/images/files offline)
// ============================================================================

function openMediaDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalBlob(id: string, blob: Blob): Promise<boolean> {
  try {
    const db = await openMediaDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(blob, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

export async function getLocalBlob(id: string): Promise<Blob | null> {
  try {
    const db = await openMediaDB();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteLocalBlob(id: string): Promise<void> {
  try {
    const db = await openMediaDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export async function clearAllLocalBlobs(): Promise<void> {
  try {
    const db = await openMediaDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

// ============================================================================
// THUMBNAIL & METADATA EXTRACTION (Image / Video / YouTube)
// ============================================================================

export function extractYouTubeId(url: string): string | null {
  const m = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return m ? m[1] : null;
}

export function getYouTubeThumbnail(url: string): string | null {
  const id = extractYouTubeId(url);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
}

export function classifyFile(file: File): ItemType {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'].includes(ext)) return 'image';
  if (['mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi'].includes(ext)) return 'video';
  return 'file';
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'วิดีโอ';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function isCanvasMostlyBlack(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  try {
    const data = ctx.getImageData(0, 0, w, h).data;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 64) {
      sum += data[i] + data[i + 1] + data[i + 2];
      count += 3;
    }
    return count > 0 && sum / count < 12;
  } catch {
    return false;
  }
}

export function generateImageThumbnail(file: File, maxDim = 480): Promise<string> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.78));
        } else {
          resolve('');
        }
      } catch {
        resolve('');
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve('');
    };
    img.src = url;
  });
}

export function generateVideoPoster(
  file: File,
  maxDim = 480
): Promise<{ thumbnail: string; duration: string }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;

    let done = false;
    let attempt = 0;
    const finish = (thumbnail: string, duration: string) => {
      if (done) return;
      done = true;
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve({ thumbnail, duration });
    };

    const timer = window.setTimeout(
      () => finish('', formatDuration(video.duration)),
      9000
    );

    const captureFrame = () => {
      try {
        const vw = video.videoWidth || 480;
        const vh = video.videoHeight || 270;
        const scale = Math.min(1, maxDim / Math.max(vw, vh));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vw * scale));
        canvas.height = Math.max(1, Math.round(vh * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const tooDark = isCanvasMostlyBlack(ctx, canvas.width, canvas.height);
          if (tooDark && attempt === 0 && Number.isFinite(video.duration) && video.duration > 2) {
            attempt = 1;
            video.currentTime = Math.min(video.duration * 0.35, Math.max(3, video.duration - 1));
            return;
          }
          window.clearTimeout(timer);
          finish(canvas.toDataURL('image/jpeg', 0.78), formatDuration(video.duration));
          return;
        }
      } catch {
        // Fallback below
      }
      window.clearTimeout(timer);
      finish('', formatDuration(video.duration));
    };

    video.onloadeddata = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
      const targetTime = Math.min(2.0, dur * 0.15);
      try {
        video.currentTime = targetTime;
      } catch {
        captureFrame();
      }
    };

    video.onseeked = () => {
      window.requestAnimationFrame(captureFrame);
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      finish('', 'วิดีโอ');
    };

    video.src = url;
  });
}

// ============================================================================
// CLOUD UPLOAD (Google Drive Primary — Unlimited File Size! + Supabase Fallback)
// ============================================================================

export async function uploadMediaFile(
  file: File,
  itemId: string,
  userId?: string | null,
  onProgress?: (pct: number, loadedMB: number, totalMB: number) => void,
  driveFolder?: { folderName?: string; folderId?: string; isPrivate?: boolean }
): Promise<{
  driveFileId?: string;
  driveFolderId?: string;
  storagePath?: string;
  localMediaId: string;
  cloudUploaded: boolean;
  provider?: 'gdrive' | 'supabase' | 'local';
  localOnlyReason?: string;
  cloudError?: string;
}> {
  const localMediaId = itemId;
  // Always save locally in IndexedDB for instant 0ms playback & offline access
  await saveLocalBlob(localMediaId, file);

  if (!userId) {
    return {
      localMediaId,
      cloudUploaded: false,
      provider: 'local',
      localOnlyReason: 'เก็บในเครื่อง (ยังไม่ได้ล็อกอิน)',
    };
  }

  // 1. Primary Cloud Storage: User's own Google Drive (NO 50 MB limit — supports 200 MB / multi-GB!)
  const driveToken = getDriveToken(userId);
  if (driveToken) {
    try {
      const { fileId, folderId } = await uploadFileToGoogleDrive(
        file,
        driveToken,
        userId,
        onProgress,
        driveFolder?.folderName,
        driveFolder?.folderId,
        driveFolder?.isPrivate
      );
      return {
        driveFileId: fileId,
        driveFolderId: folderId,
        localMediaId,
        cloudUploaded: true,
        provider: 'gdrive',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'อัปโหลด Google Drive ไม่สำเร็จ';
      // If Drive auth expired or API not enabled yet, fall through gracefully
      if (file.size / (1024 * 1024) > MAX_SUPABASE_FILE_SIZE_MB) {
        return {
          localMediaId,
          cloudUploaded: false,
          provider: 'local',
          localOnlyReason:
            msg === 'DRIVE_AUTH_EXPIRED'
              ? 'เก็บในเครื่อง (กรุณากดเชื่อมต่อ Google Drive ใหม่)'
              : 'เก็บในเครื่อง (รอเปิด Google Drive API)',
          cloudError: msg,
        };
      }
    }
  }

  // 2. Fallback: Supabase Storage (for files <= 48 MB when Google Drive isn't connected yet)
  const sizeMB = file.size / (1024 * 1024);
  if (supabase && sizeMB <= MAX_SUPABASE_FILE_SIZE_MB) {
    const ext = file.name.includes('.') ? `.${file.name.split('.').pop()?.toLowerCase()}` : '';
    const storagePath = `${userId}/${itemId}${ext}`;
    const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(storagePath, file, {
      contentType: file.type || 'application/octet-stream',
      upsert: true,
    });
    if (!error) {
      return {
        storagePath,
        localMediaId,
        cloudUploaded: true,
        provider: 'supabase',
      };
    }
  }

  return {
    localMediaId,
    cloudUploaded: false,
    provider: 'local',
    localOnlyReason: 'เก็บในเครื่อง (กดเชื่อมต่อ Google Drive เพื่อซิงค์ข้ามเครื่อง)',
  };
}

export async function resolvePlayableMediaUrl(
  item: SavedItem,
  userId?: string | null,
  options?: {
    onProgress?: (pct: number, loadedMB: number, totalMB: number) => void;
    signal?: AbortSignal;
  }
): Promise<{ url: string | null; revoke?: () => void; driveFallbackUrl?: string }> {
  const driveCacheKey = item.driveFileId ? `drive_${item.driveFileId}` : undefined;
  const primaryCacheKey = item.localMediaId || driveCacheKey;

  // 1. Try local IndexedDB blob first (zero latency, works offline!)
  if (primaryCacheKey) {
    const blob = await getLocalBlob(primaryCacheKey);
    if (blob) {
      const objectUrl = URL.createObjectURL(blob);
      return { url: objectUrl, revoke: () => URL.revokeObjectURL(objectUrl) };
    }
  }
  if (driveCacheKey && driveCacheKey !== primaryCacheKey) {
    const cachedDriveBlob = await getLocalBlob(driveCacheKey);
    if (cachedDriveBlob) {
      const objectUrl = URL.createObjectURL(cachedDriveBlob);
      return { url: objectUrl, revoke: () => URL.revokeObjectURL(objectUrl) };
    }
  }

  // 2. Try Google Drive (cross-device sync for ANY size including 200 MB+ videos!)
  if (item.driveFileId) {
    const expectedBytes = item.fileSizeMB ? Math.round(item.fileSizeMB * 1024 * 1024) : undefined;
    let driveToken = getDriveToken(userId) || (await refreshDriveTokenFromServer(userId));
    if (driveToken && !options?.signal?.aborted) {
      let blob: Blob | null = null;
      try {
        blob = await fetchDriveFileBlob(
          item.driveFileId,
          driveToken,
          options?.onProgress,
          options?.signal,
          expectedBytes
        );
      } catch (err) {
        if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED' && !options?.signal?.aborted) {
          const renewed = await refreshDriveTokenFromServer(userId);
          if (renewed) {
            driveToken = renewed;
            try {
              blob = await fetchDriveFileBlob(
                item.driveFileId,
                driveToken,
                options?.onProgress,
                options?.signal,
                expectedBytes
              );
            } catch {
              blob = null;
            }
          }
        }
      }
      if (blob && !options?.signal?.aborted) {
        // Cache locally so next time this file opens in 0ms!
        if (primaryCacheKey) {
          void saveLocalBlob(primaryCacheKey, blob);
        }
        const objectUrl = URL.createObjectURL(blob);
        return { url: objectUrl, revoke: () => URL.revokeObjectURL(objectUrl) };
      }
    }
    return {
      url: null,
      driveFallbackUrl: `https://drive.google.com/file/d/${item.driveFileId}/view`,
    };
  }

  // 3. Try Supabase Storage signed URL (backward compatible)
  if (item.storagePath && supabase) {
    const { data, error } = await supabase.storage
      .from(MEDIA_BUCKET)
      .createSignedUrl(item.storagePath, 60 * 60);
    if (!error && data?.signedUrl) {
      return { url: data.signedUrl };
    }
  }

  // 4. Fallback to direct URL or thumbnail
  if (item.url && /^https?:\/\//i.test(item.url)) {
    return { url: item.url };
  }
  if (item.thumbnail) {
    return { url: item.thumbnail };
  }
  return { url: null };
}

export async function removeMediaAssets(item: SavedItem, userId?: string | null): Promise<void> {
  if (item.localMediaId) {
    await deleteLocalBlob(item.localMediaId);
  }
  if (item.driveFileId) {
    await deleteLocalBlob(`drive_${item.driveFileId}`);
    const driveToken = getDriveToken(userId);
    if (driveToken) {
      await deleteDriveFile(item.driveFileId, driveToken);
    }
  }
  if (item.storagePath && supabase) {
    await supabase.storage.from(MEDIA_BUCKET).remove([item.storagePath]);
  }
}

export interface SupabaseMediaFileSummary {
  storagePath: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  createdAt?: string;
}

export async function listSupabaseMediaFiles(
  userId: string
): Promise<SupabaseMediaFileSummary[]> {
  if (!supabase || !userId) return [];
  try {
    const { data, error } = await supabase.storage
      .from(MEDIA_BUCKET)
      .list(userId, { limit: 200, sortBy: { column: 'created_at', order: 'desc' } });
    if (error || !data) return [];
    return data
      .filter((f) => Boolean(f.name && !f.name.endsWith('/') && f.id))
      .map((f) => {
        const meta = (f.metadata || {}) as { mimetype?: string; size?: number };
        return {
          storagePath: `${userId}/${f.name}`,
          name: f.name,
          mimeType: meta.mimetype || '',
          sizeBytes: Number(meta.size || 0),
          createdAt: f.created_at || undefined,
        };
      });
  } catch {
    return [];
  }
}

export async function downloadSupabaseMediaBlob(storagePath: string): Promise<Blob | null> {
  if (!supabase || !storagePath) return null;
  try {
    const { data, error } = await supabase.storage.from(MEDIA_BUCKET).download(storagePath);
    if (error || !data) return null;
    return data;
  } catch {
    return null;
  }
}
