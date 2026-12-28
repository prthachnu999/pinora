import { supabase } from '../lib/supabase';
import {
  deleteDriveFile,
  fetchDriveFileBlob,
  fetchDriveThumbnailLink,
  findPinoraSubfolderId,
  getDriveToken,
  getOrCreateChildFolder,
  getOrCreatePinoraFolder,
  getOrCreatePinoraSubfolder,
  getOrCreatePinoraVaultFolder,
  moveDriveItemToParent,
  refreshDriveTokenFromServer,
  uploadFileToGoogleDrive,
} from './googleDriveService';
import {
  buildMediaProxyUrl,
  downloadUrlBlobViaRailway,
  downloadUrlToDriveViaRailway,
  getRailwayMediaApiUrl,
  isAudioPlatformUrl,
  isCloudDownloadableMediaUrl,
  shouldProxyMediaUrl,
} from './linkPreviewService';
import {
  decryptVaultBlobIfNeeded,
  encryptFileForVault,
  hasActiveVaultKey,
  isEncryptedVaultBlob,
} from './vaultCryptoService';
import type { ExtractedMediaItem, ItemType, SavedItem } from '../types/pinora';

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

const AUDIO_EXTENSIONS = new Set([
  'mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac', 'opus', 'wma', 'aiff', 'aif', 'weba', 'amr', 'mid', 'midi',
]);

const TEXT_PREVIEW_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'json', 'csv', 'tsv', 'log', 'xml', 'yaml', 'yml',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'css', 'scss', 'html', 'htm',
  'py', 'sql', 'sh', 'bat', 'ini', 'env', 'toml',
]);

const OFFICE_DOC_EXTENSIONS = new Set([
  'docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt', 'odt', 'ods', 'odp', 'rtf', 'pages', 'numbers', 'key',
]);

const SHORTCUT_EXTENSIONS = new Set(['lnk', 'url']);

export function isOfficeDocumentItem(
  item?: Pick<SavedItem, 'type' | 'mimeType' | 'fileName' | 'title'> | null
): boolean {
  if (!item) return false;
  if (item.type === 'image' || item.type === 'video' || isAudioItem(item)) return false;
  const mime = (item.mimeType || '').toLowerCase();
  if (
    mime.includes('officedocument.wordprocessingml') ||
    mime.includes('officedocument.spreadsheetml') ||
    mime.includes('officedocument.presentationml') ||
    mime.includes('msword') ||
    mime.includes('ms-excel') ||
    mime.includes('ms-powerpoint') ||
    mime.includes('vnd.oasis.opendocument')
  ) {
    return true;
  }
  const nameToCheck = (item.fileName || item.title || '').toLowerCase();
  const ext = nameToCheck.includes('.') ? nameToCheck.split('.').pop() || '' : '';
  return OFFICE_DOC_EXTENSIONS.has(ext);
}

export function isShortcutFile(
  target?: Pick<SavedItem, 'mimeType' | 'fileName' | 'title'> | File | null
): boolean {
  if (!target) return false;
  const isNativeFile = 'name' in target && typeof target.name === 'string' && 'size' in target;
  const mime = (isNativeFile ? (target as File).type : (target as Pick<SavedItem, 'mimeType'>).mimeType || '').toLowerCase();
  if (mime === 'application/x-ms-shortcut' || mime === 'application/internet-shortcut') {
    return true;
  }
  const itemTarget = target as Pick<SavedItem, 'fileName' | 'title'>;
  const nameToCheck = (
    isNativeFile ? (target as File).name : itemTarget.fileName || itemTarget.title || ''
  ).toLowerCase();
  const ext = nameToCheck.includes('.') ? nameToCheck.split('.').pop() || '' : '';
  return SHORTCUT_EXTENSIONS.has(ext);
}

function normalizeExtractedShortcutUrl(raw: string): string | null {
  const cleaned = raw.trim().replace(/[),.;'"<>\]\\]+$/g, '');
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export async function parseShortcutBlobToUrl(
  blob: Blob,
  _fileName?: string
): Promise<string | null> {
  try {
    const buffer = await blob.slice(0, 65536).arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length === 0) return null;

    const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    // 1. Check Windows .url INI format first
    const iniMatch = utf8.match(/^\s*URL\s*=\s*(https?:\/\/[^\s\r\n]+)/im);
    if (iniMatch?.[1]) {
      const normalized = normalizeExtractedShortcutUrl(iniMatch[1]);
      if (normalized) return normalized;
    }

    // 2. Decode UTF-16LE at both even and odd byte offsets
    // (real Windows .lnk files frequently store UTF-16LE arguments at odd offsets!)
    const evenBytes = bytes.subarray(0, bytes.length - (bytes.length % 2));
    const utf16Even = new TextDecoder('utf-16le', { fatal: false }).decode(evenBytes);
    const oddLen = bytes.length > 1 ? bytes.length - 1 : 0;
    const oddBytes = oddLen > 0 ? bytes.subarray(1, 1 + oddLen - (oddLen % 2)) : new Uint8Array(0);
    const utf16Odd = oddBytes.length > 0 ? new TextDecoder('utf-16le', { fatal: false }).decode(oddBytes) : '';

    const urlPattern = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/g;
    for (const candidateText of [utf8, utf16Even, utf16Odd]) {
      const matches = candidateText.match(urlPattern);
      if (!matches) continue;
      for (const m of matches) {
        const normalized = normalizeExtractedShortcutUrl(m);
        if (normalized) return normalized;
      }
    }
    return null;
  } catch {
    return null;
  }
}

const DRIVE_THUMB_PREFIX = 'thumb_';

export async function getCachedDriveThumbnailBlob(driveFileId: string): Promise<Blob | null> {
  if (!driveFileId) return null;
  const blob = await getLocalBlob(`${DRIVE_THUMB_PREFIX}${driveFileId}`);
  if (blob && blob.size > 0 && blob.type.startsWith('image/')) {
    return blob;
  }
  return null;
}

export async function cacheDriveThumbnailFromUrl(
  driveFileId: string,
  thumbUrl: string
): Promise<Blob | null> {
  if (!driveFileId || !thumbUrl || !/^https?:\/\//i.test(thumbUrl)) return null;
  // Never fetch() googleusercontent.com URLs — they block cross-origin fetch with CORS errors.
  // Normal <img> tags render them cleanly without console errors.
  if (thumbUrl.includes('googleusercontent.com')) return null;
  try {
    const res = await fetch(thumbUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size > 0 && blob.type.startsWith('image/')) {
      await saveLocalBlob(`${DRIVE_THUMB_PREFIX}${driveFileId}`, blob);
      return blob;
    }
    return null;
  } catch {
    return null;
  }
}

export async function resolveFreshDriveThumbnail(
  driveFileId: string,
  userId?: string | null
): Promise<{ blob?: Blob; remoteUrl?: string } | null> {
  if (!driveFileId) return null;
  let driveToken = getDriveToken(userId) || (await refreshDriveTokenFromServer(userId));
  if (!driveToken) return null;

  let freshUrl: string | null = null;
  try {
    freshUrl = await fetchDriveThumbnailLink(driveFileId, driveToken);
  } catch (err) {
    if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
      const renewed = await refreshDriveTokenFromServer(userId);
      if (renewed) {
        driveToken = renewed;
        try {
          freshUrl = await fetchDriveThumbnailLink(driveFileId, driveToken);
        } catch {
          freshUrl = null;
        }
      }
    }
  }

  if (!freshUrl) return null;
  const cached = await cacheDriveThumbnailFromUrl(driveFileId, freshUrl);
  return { blob: cached ?? undefined, remoteUrl: freshUrl };
}

export function classifyFile(file: File): ItemType {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'].includes(ext)) return 'image';
  if (['mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi'].includes(ext)) return 'video';
  if (AUDIO_EXTENSIONS.has(ext)) return 'audio';
  return 'file';
}

export function isAudioItem(item?: Pick<SavedItem, 'type' | 'mimeType' | 'fileName' | 'title'> | null): boolean {
  if (!item) return false;
  if (item.type === 'audio') return true;
  if (item.mimeType?.toLowerCase().startsWith('audio/')) return true;
  const nameToCheck = (item.fileName || item.title || '').toLowerCase();
  const ext = nameToCheck.includes('.') ? nameToCheck.split('.').pop() || '' : '';
  return AUDIO_EXTENSIONS.has(ext);
}

export function isMarkdownItem(item?: Pick<SavedItem, 'mimeType' | 'fileName' | 'title'> | null): boolean {
  if (!item) return false;
  const mime = (item.mimeType || '').toLowerCase();
  if (mime === 'text/markdown' || mime === 'text/x-markdown') return true;
  const nameToCheck = (item.fileName || item.title || '').toLowerCase();
  return nameToCheck.endsWith('.md') || nameToCheck.endsWith('.markdown');
}

export function isTextPreviewableItem(item?: Pick<SavedItem, 'type' | 'mimeType' | 'fileName' | 'title'> | null): boolean {
  if (!item) return false;
  if (item.type === 'image' || item.type === 'video' || isAudioItem(item)) return false;
  const mime = (item.mimeType || '').toLowerCase();
  if (mime.startsWith('text/') || mime === 'application/json' || mime === 'application/xml') return true;
  const nameToCheck = (item.fileName || item.title || '').toLowerCase();
  const ext = nameToCheck.includes('.') ? nameToCheck.split('.').pop() || '' : '';
  return TEXT_PREVIEW_EXTENSIONS.has(ext);
}

export function extractAudioDuration(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    let done = false;
    const finish = (dur?: string) => {
      if (done) return;
      done = true;
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      resolve(dur);
    };
    const timer = window.setTimeout(() => finish(undefined), 5000);
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const secs = audio.duration;
      if (Number.isFinite(secs) && secs > 0) {
        const hrs = Math.floor(secs / 3600);
        const mins = Math.floor((secs % 3600) / 60);
        const rem = Math.floor(secs % 60);
        finish(
          hrs > 0
            ? `${hrs}:${mins.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`
            : `${mins}:${rem.toString().padStart(2, '0')}`
        );
      } else {
        finish(undefined);
      }
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      finish(undefined);
    };
    audio.src = url;
  });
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
  driveFolder?: {
    folderName?: string;
    folderId?: string;
    isPrivate?: boolean;
    explicitParentFolderId?: string;
  }
): Promise<{
  driveFileId?: string;
  driveFolderId?: string;
  storagePath?: string;
  localMediaId: string;
  cloudUploaded: boolean;
  isEncrypted?: boolean;
  provider?: 'gdrive' | 'supabase' | 'local';
  localOnlyReason?: string;
  cloudError?: string;
}> {
  const localMediaId = itemId;
  const shouldEncrypt = Boolean(driveFolder?.isPrivate && hasActiveVaultKey());
  const storageFile = shouldEncrypt ? await encryptFileForVault(file) : file;

  // Always save locally in IndexedDB (encrypted when private vault is active) for 0ms playback & offline access
  await saveLocalBlob(localMediaId, storageFile);

  if (!userId) {
    return {
      localMediaId,
      cloudUploaded: false,
      isEncrypted: shouldEncrypt || undefined,
      provider: 'local',
      localOnlyReason: 'เก็บในเครื่อง (ยังไม่ได้ล็อกอิน)',
    };
  }

  // 1. Primary Cloud Storage: User's own Google Drive (NO 50 MB limit — supports 200 MB / multi-GB!)
  const driveToken = getDriveToken(userId);
  if (driveToken) {
    try {
      const { fileId, folderId } = await uploadFileToGoogleDrive(
        storageFile,
        driveToken,
        userId,
        onProgress,
        driveFolder?.folderName,
        driveFolder?.folderId,
        driveFolder?.isPrivate,
        driveFolder?.explicitParentFolderId
      );
      return {
        driveFileId: fileId,
        driveFolderId: folderId,
        localMediaId,
        cloudUploaded: true,
        isEncrypted: shouldEncrypt || undefined,
        provider: 'gdrive',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'อัปโหลด Google Drive ไม่สำเร็จ';
      // If Drive auth expired or API not enabled yet, fall through gracefully
      if (storageFile.size / (1024 * 1024) > MAX_SUPABASE_FILE_SIZE_MB) {
        return {
          localMediaId,
          cloudUploaded: false,
          isEncrypted: shouldEncrypt || undefined,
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
  const sizeMB = storageFile.size / (1024 * 1024);
  if (supabase && sizeMB <= MAX_SUPABASE_FILE_SIZE_MB) {
    const ext = storageFile.name.includes('.') ? `.${storageFile.name.split('.').pop()?.toLowerCase()}` : '';
    const storagePath = `${userId}/${itemId}${ext}`;
    const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(storagePath, storageFile, {
      contentType: storageFile.type || 'application/octet-stream',
      upsert: true,
    });
    if (!error) {
      return {
        storagePath,
        localMediaId,
        cloudUploaded: true,
        isEncrypted: shouldEncrypt || undefined,
        provider: 'supabase',
      };
    }
  }

  return {
    localMediaId,
    cloudUploaded: false,
    isEncrypted: shouldEncrypt || undefined,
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

  const toPlayableObjectUrl = async (rawBlob: Blob): Promise<{ url: string | null; revoke?: () => void }> => {
    try {
      const decrypted = await decryptVaultBlobIfNeeded(rawBlob);
      const objectUrl = URL.createObjectURL(decrypted.blob);
      return { url: objectUrl, revoke: () => URL.revokeObjectURL(objectUrl) };
    } catch {
      return { url: null };
    }
  };

  // 1. Try local IndexedDB blob first (zero latency, works offline!)
  if (primaryCacheKey) {
    const blob = await getLocalBlob(primaryCacheKey);
    if (blob) {
      return toPlayableObjectUrl(blob);
    }
  }
  if (driveCacheKey && driveCacheKey !== primaryCacheKey) {
    const cachedDriveBlob = await getLocalBlob(driveCacheKey);
    if (cachedDriveBlob) {
      return toPlayableObjectUrl(cachedDriveBlob);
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
        // Cache raw (encrypted when private) blob locally so next time this file opens in 0ms!
        if (primaryCacheKey) {
          void saveLocalBlob(primaryCacheKey, blob);
        }
        return toPlayableObjectUrl(blob);
      }
    }
    return {
      url: null,
      driveFallbackUrl: item.isEncrypted
        ? undefined
        : `https://drive.google.com/file/d/${item.driveFileId}/view`,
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

export function getAllItemDriveFileIds(item: SavedItem): string[] {
  const ids = new Set<string>();
  if (item.driveFileId) ids.add(item.driveFileId);
  if (item.mediaItems && item.mediaItems.length > 0) {
    for (const m of item.mediaItems) {
      if (m.driveFileId) ids.add(m.driveFileId);
    }
  }
  return Array.from(ids);
}

export function isItemArchivedToDrive(item: SavedItem): boolean {
  if (item.mediaItems && item.mediaItems.length > 0) {
    return item.mediaItems.every((m) => Boolean(m.driveFileId));
  }
  return Boolean(item.driveFileId);
}

export async function resolveSlideMediaBlob(
  slide: ExtractedMediaItem,
  userId?: string | null,
  options?: { signal?: AbortSignal }
): Promise<Blob | null> {
  const driveCacheKey = slide.driveFileId ? `drive_${slide.driveFileId}` : undefined;
  const primaryCacheKey = slide.localMediaId || driveCacheKey;

  const unwrapIfEncrypted = async (rawBlob: Blob): Promise<Blob | null> => {
    try {
      const decrypted = await decryptVaultBlobIfNeeded(rawBlob);
      return decrypted.blob;
    } catch {
      return null;
    }
  };

  if (primaryCacheKey) {
    const local = await getLocalBlob(primaryCacheKey);
    if (local) return unwrapIfEncrypted(local);
  }
  if (driveCacheKey && driveCacheKey !== primaryCacheKey) {
    const cachedDrive = await getLocalBlob(driveCacheKey);
    if (cachedDrive) return unwrapIfEncrypted(cachedDrive);
  }

  if (!slide.driveFileId) return null;

  let driveToken = getDriveToken(userId) || (await refreshDriveTokenFromServer(userId));
  if (!driveToken || options?.signal?.aborted) return null;

  const expectedBytes = slide.fileSizeMB ? Math.round(slide.fileSizeMB * 1024 * 1024) : undefined;
  let blob: Blob | null = null;
  try {
    blob = await fetchDriveFileBlob(slide.driveFileId, driveToken, undefined, options?.signal, expectedBytes);
  } catch (err) {
    if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED' && !options?.signal?.aborted) {
      const renewed = await refreshDriveTokenFromServer(userId);
      if (renewed) {
        driveToken = renewed;
        try {
          blob = await fetchDriveFileBlob(slide.driveFileId, driveToken, undefined, options?.signal, expectedBytes);
        } catch {
          blob = null;
        }
      }
    }
  }

  if (blob && !options?.signal?.aborted) {
    if (primaryCacheKey) {
      void saveLocalBlob(primaryCacheKey, blob);
    }
    return unwrapIfEncrypted(blob);
  }
  return null;
}

export async function resolveSlideMediaUrl(
  slide: ExtractedMediaItem,
  userId?: string | null,
  options?: { signal?: AbortSignal }
): Promise<{ url: string | null; revoke?: () => void }> {
  const blob = await resolveSlideMediaBlob(slide, userId, options);
  if (!blob) return { url: null };
  const objectUrl = URL.createObjectURL(blob);
  return { url: objectUrl, revoke: () => URL.revokeObjectURL(objectUrl) };
}

function sanitizeArchiveBaseName(raw: string): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 64) || 'pinora_media';
}

function inferSlideArchiveMeta(
  slide: ExtractedMediaItem,
  blobType?: string
): { ext: string; mime: string } {
  const typeLower = (blobType || '').toLowerCase();
  if (typeLower.includes('png')) return { ext: 'png', mime: 'image/png' };
  if (typeLower.includes('webp')) return { ext: 'webp', mime: 'image/webp' };
  if (typeLower.includes('gif')) return { ext: 'gif', mime: 'image/gif' };
  if (typeLower.includes('jpeg') || typeLower.includes('jpg')) return { ext: 'jpg', mime: 'image/jpeg' };
  if (typeLower.includes('webm')) {
    return { ext: 'webm', mime: slide.kind === 'audio' ? 'audio/webm' : 'video/webm' };
  }
  if (typeLower.includes('mp4')) {
    return { ext: slide.kind === 'audio' ? 'm4a' : 'mp4', mime: slide.kind === 'audio' ? 'audio/mp4' : 'video/mp4' };
  }
  if (typeLower.includes('mpeg') || typeLower.includes('mp3')) return { ext: 'mp3', mime: 'audio/mpeg' };
  if (typeLower.includes('pdf')) return { ext: 'pdf', mime: 'application/pdf' };

  const ext = (slide.ext || '').replace(/^\./, '').toLowerCase();
  if (ext === 'png') return { ext: 'png', mime: 'image/png' };
  if (ext === 'webp') return { ext: 'webp', mime: 'image/webp' };
  if (ext === 'gif') return { ext: 'gif', mime: 'image/gif' };
  if (ext === 'jpg' || ext === 'jpeg') return { ext: 'jpg', mime: 'image/jpeg' };
  if (ext === 'mp4') return { ext: 'mp4', mime: 'video/mp4' };
  if (ext === 'mp3') return { ext: 'mp3', mime: 'audio/mpeg' };
  if (slide.kind === 'video') return { ext: 'mp4', mime: 'video/mp4' };
  if (slide.kind === 'audio') return { ext: 'mp3', mime: 'audio/mpeg' };
  if (slide.kind === 'image') return { ext: 'jpg', mime: 'image/jpeg' };
  return { ext: 'bin', mime: 'application/octet-stream' };
}

async function downloadSlideBlobForArchive(
  slide: ExtractedMediaItem,
  referer?: string
): Promise<Blob | null> {
  const proxyUrl = buildMediaProxyUrl(slide.url, { referer });
  const primaryUrl = shouldProxyMediaUrl(slide.url) ? proxyUrl : slide.url;
  const candidates = primaryUrl === proxyUrl ? [proxyUrl] : [primaryUrl, proxyUrl];

  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const blob = await res.blob();
      if (blob.size > 0) return blob;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export async function archiveItemMediaToDrive(
  item: SavedItem,
  userId: string,
  driveFolder?: { folderName?: string; folderId?: string; isPrivate?: boolean },
  onProgress?: (info: {
    current: number;
    total: number;
    fileName: string;
    pct: number;
    phase: 'downloading' | 'uploading';
  }) => void
): Promise<{
  updatedItem: SavedItem;
  uploadedCount: number;
  failedCount: number;
  driveFolderId?: string;
}> {
  const slides = item.mediaItems ?? [];
  const canUseRailwayCloud = Boolean(
    item.url && isCloudDownloadableMediaUrl(item.url) && getRailwayMediaApiUrl() && !item.driveFileId
  );
  if (slides.length === 0 && !canUseRailwayCloud) {
    return { updatedItem: item, uploadedCount: 0, failedCount: 0 };
  }

  let driveToken = getDriveToken(userId) || (await refreshDriveTokenFromServer(userId));
  if (!driveToken) {
    throw new Error('DRIVE_NOT_CONNECTED');
  }

  const baseTitle = sanitizeArchiveBaseName(item.title);
  let resolvedFolderId = driveFolder?.folderId;

  const runRailwayCloudArchive = async (): Promise<{
    updatedItem: SavedItem;
    uploadedCount: number;
    failedCount: number;
    driveFolderId?: string;
  } | null> => {
    if (!canUseRailwayCloud || !item.url) return null;
    const isAudio = item.type === 'audio' || isAudioPlatformUrl(item.url);
    const mode: 'mp4' | 'mp3' = isAudio ? 'mp3' : 'mp4';
    if (driveFolder?.isPrivate && !hasActiveVaultKey()) {
      throw new Error('VAULT_LOCKED');
    }
    const shouldEncrypt = Boolean(driveFolder?.isPrivate);

    onProgress?.({
      current: 1,
      total: 1,
      fileName: baseTitle,
      pct: 15,
      phase: 'downloading',
    });

    if (shouldEncrypt) {
      const fetched = await downloadUrlBlobViaRailway(item.url, { mode, quality: '1080' });
      if (!fetched) {
        throw new Error('VAULT_CLOUD_DOWNLOAD_FAILED');
      }
      const rawFile = new File([fetched.blob], fetched.filename, { type: fetched.mimeType });
      const storageFile = await encryptFileForVault(rawFile);
      const localId = `${item.id}_cloud_media`;
      await saveLocalBlob(localId, storageFile);

      onProgress?.({ current: 1, total: 1, fileName: fetched.filename, pct: 60, phase: 'uploading' });
      const uploaded = await uploadFileToGoogleDrive(
        storageFile,
        driveToken!,
        userId,
        (filePct) =>
          onProgress?.({
            current: 1,
            total: 1,
            fileName: fetched.filename,
            pct: Math.min(99, 60 + Math.round(filePct * 0.39)),
            phase: 'uploading',
          }),
        driveFolder?.folderName,
        resolvedFolderId,
        true
      );
      if (uploaded.folderId && !resolvedFolderId) resolvedFolderId = uploaded.folderId;
      const sizeMB = +(rawFile.size / (1024 * 1024)).toFixed(2);
      const mediaEntry: ExtractedMediaItem = {
        url: item.url,
        kind: isAudio ? 'audio' : 'video',
        ext: isAudio ? 'mp3' : 'mp4',
        thumb: item.thumbnail,
        title: item.title,
        driveFileId: uploaded.fileId,
        localMediaId: localId,
        fileName: fetched.filename,
        fileSizeMB: sizeMB,
        mimeType: fetched.mimeType,
        isEncrypted: true,
      };
      const nextMediaItems = slides.length > 0
        ? slides.map((s, idx) => (idx === 0 ? { ...s, ...mediaEntry } : s))
        : [mediaEntry];
      return {
        updatedItem: {
          ...item,
          type: isAudio ? 'audio' : 'video',
          driveFileId: uploaded.fileId,
          localMediaId: localId,
          fileName: fetched.filename,
          mimeType: fetched.mimeType,
          fileSizeMB: sizeMB,
          isEncrypted: true,
          mediaItems: nextMediaItems,
        },
        uploadedCount: 1,
        failedCount: 0,
        driveFolderId: resolvedFolderId,
      };
    }

    // Resolve exact target folder inside Pinora Media on Google Drive so Drive organization matches native uploads
    let targetParentFolderId = resolvedFolderId;
    try {
      targetParentFolderId = driveFolder?.folderName
        ? await getOrCreatePinoraSubfolder(
            driveToken!,
            userId,
            driveFolder.folderName,
            resolvedFolderId,
            Boolean(driveFolder.isPrivate)
          )
        : driveFolder?.isPrivate
        ? await getOrCreatePinoraVaultFolder(driveToken!, userId)
        : await getOrCreatePinoraFolder(driveToken!, userId);
      if (driveFolder?.folderName && !resolvedFolderId) {
        resolvedFolderId = targetParentFolderId;
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
        const renewed = await refreshDriveTokenFromServer(userId);
        if (renewed) {
          driveToken = renewed;
          targetParentFolderId = driveFolder?.folderName
            ? await getOrCreatePinoraSubfolder(driveToken, userId, driveFolder.folderName, resolvedFolderId, Boolean(driveFolder.isPrivate))
            : await getOrCreatePinoraFolder(driveToken, userId);
        }
      }
    }

    const rcloneFolder = driveFolder?.folderName
      ? `gdrive:Pinora Media/${driveFolder.folderName.replace(/[\\/]/g, '-').trim()}`
      : 'gdrive:Pinora Media';

    onProgress?.({
      current: 1,
      total: 1,
      fileName: baseTitle,
      pct: 45,
      phase: 'uploading',
    });

    const rwResult = await downloadUrlToDriveViaRailway(item.url, {
      folder: rcloneFolder,
      mode,
      quality: '1080',
      driveAccessToken: driveToken || '',
      driveFolderId: targetParentFolderId || '',
    });
    if (rwResult.driveFolderId && !resolvedFolderId && driveFolder?.folderName) {
      resolvedFolderId = rwResult.driveFolderId;
    }
    const sizeMB = rwResult.fileSizeBytes > 0 ? +(rwResult.fileSizeBytes / (1024 * 1024)).toFixed(2) : item.fileSizeMB;
    const mediaEntry: ExtractedMediaItem = {
      url: item.url,
      kind: isAudio ? 'audio' : 'video',
      ext: isAudio ? 'mp3' : 'mp4',
      thumb: item.thumbnail,
      title: item.title,
      driveFileId: rwResult.driveFileId,
      fileName: rwResult.filename,
      fileSizeMB: sizeMB,
      mimeType: rwResult.mimeType,
    };
    const nextMediaItems = slides.length > 0
      ? slides.map((s, idx) => (idx === 0 ? { ...s, ...mediaEntry } : s))
      : [mediaEntry];

    onProgress?.({
      current: 1,
      total: 1,
      fileName: rwResult.filename,
      pct: 100,
      phase: 'uploading',
    });

    return {
      updatedItem: {
        ...item,
        type: isAudio ? 'audio' : 'video',
        driveFileId: rwResult.driveFileId,
        fileName: rwResult.filename,
        mimeType: rwResult.mimeType,
        fileSizeMB: sizeMB,
        mediaItems: nextMediaItems,
      },
      uploadedCount: 1,
      failedCount: 0,
      driveFolderId: resolvedFolderId,
    };
  };

  // Fast-path: single video/audio link (YouTube, TikTok, FB, IG Reel, X, Reddit, SoundCloud, etc.)
  // directly via Railway Cloud Downloader -> Google Drive (Pinora Media)
  const isSingleCloudVideoOrAudio =
    canUseRailwayCloud &&
    (slides.length === 0 ||
      (slides.length === 1 && (slides[0].kind === 'video' || slides[0].kind === 'audio')) ||
      (slides.length === 1 && slides[0].kind === 'image' && item.type === 'video'));

  if (isSingleCloudVideoOrAudio) {
    try {
      const rwArchived = await runRailwayCloudArchive();
      if (rwArchived) return rwArchived;
    } catch (err) {
      if (err instanceof Error && err.message === 'VAULT_LOCKED') {
        throw err;
      }
      // If private Vault encryption download failed, never fall through to unencrypted upload
      if (driveFolder?.isPrivate) {
        return { updatedItem: item, uploadedCount: 0, failedCount: 1, driveFolderId: resolvedFolderId };
      }
      // Fall through to legacy browser-proxy slide archive if slides exist
      if (slides.length === 0) {
        return { updatedItem: item, uploadedCount: 0, failedCount: 1, driveFolderId: resolvedFolderId };
      }
    }
  }

  const pendingIndices = slides
    .map((s, idx) => ({ s, idx }))
    .filter(({ s }) => Boolean(s.url) && !s.driveFileId);

  if (pendingIndices.length === 0) {
    return { updatedItem: item, uploadedCount: 0, failedCount: 0, driveFolderId: driveFolder?.folderId };
  }

  const referer = item.mediaReferer || item.url;
  const nextSlides = [...slides];
  let itemSubfolderId = item.driveFolderId;
  let uploadedCount = 0;
  let failedCount = 0;

  // Multi-media albums (>1 file) get their own dedicated subfolder inside the board folder so Drive stays tidy
  if (slides.length > 1) {
    const resolveItemSubfolder = async (token: string) => {
      const parentId = driveFolder?.folderName
        ? await getOrCreatePinoraSubfolder(
            token,
            userId,
            driveFolder.folderName,
            resolvedFolderId,
            Boolean(driveFolder.isPrivate)
          )
        : driveFolder?.isPrivate
        ? await getOrCreatePinoraVaultFolder(token, userId)
        : await getOrCreatePinoraFolder(token, userId);
      if (!resolvedFolderId && driveFolder?.folderName) {
        resolvedFolderId = parentId;
      }
      return getOrCreateChildFolder(token, parentId, item.title || baseTitle, itemSubfolderId);
    };
    try {
      itemSubfolderId = await resolveItemSubfolder(driveToken);
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
        const renewed = await refreshDriveTokenFromServer(userId);
        if (!renewed) throw err;
        driveToken = renewed;
        itemSubfolderId = await resolveItemSubfolder(driveToken);
      }
    }
  }

  for (let p = 0; p < pendingIndices.length; p++) {
    const { s, idx } = pendingIndices[p];
    const suffix = slides.length > 1 ? `_${String(idx + 1).padStart(2, '0')}` : '';
    const tempName = `${baseTitle}${suffix}`;
    onProgress?.({
      current: p + 1,
      total: pendingIndices.length,
      fileName: tempName,
      pct: Math.round((p / pendingIndices.length) * 100),
      phase: 'downloading',
    });

    const blob = await downloadSlideBlobForArchive(s, referer);
    if (!blob) {
      failedCount += 1;
      continue;
    }

    const { ext, mime } = inferSlideArchiveMeta(s, blob.type);
    const fileName = `${baseTitle}${suffix}.${ext}`;
    const rawFile = new File([blob], fileName, { type: mime });
    const shouldEncrypt = Boolean(driveFolder?.isPrivate && hasActiveVaultKey());
    const storageFile = shouldEncrypt ? await encryptFileForVault(rawFile) : rawFile;
    const slideLocalId = `${item.id}_slide_${idx}`;
    await saveLocalBlob(slideLocalId, storageFile);

    onProgress?.({
      current: p + 1,
      total: pendingIndices.length,
      fileName,
      pct: Math.round((p / pendingIndices.length) * 100),
      phase: 'uploading',
    });

    const tryUpload = async (token: string) =>
      uploadFileToGoogleDrive(
        storageFile,
        token,
        userId,
        (filePct) => {
          const overallPct = Math.min(
            99,
            Math.round(((p + filePct / 100) / pendingIndices.length) * 100)
          );
          onProgress?.({
            current: p + 1,
            total: pendingIndices.length,
            fileName,
            pct: overallPct,
            phase: 'uploading',
          });
        },
        driveFolder?.folderName,
        resolvedFolderId,
        driveFolder?.isPrivate,
        itemSubfolderId
      );

    try {
      let uploaded: { fileId: string; folderId?: string };
      try {
        uploaded = await tryUpload(driveToken);
      } catch (err) {
        if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
          const renewed = await refreshDriveTokenFromServer(userId);
          if (!renewed) throw err;
          driveToken = renewed;
          uploaded = await tryUpload(driveToken);
        } else {
          throw err;
        }
      }
      if (uploaded.folderId && !resolvedFolderId) {
        resolvedFolderId = uploaded.folderId;
      }
      const sizeMB = +(rawFile.size / (1024 * 1024)).toFixed(2);
      nextSlides[idx] = {
        ...s,
        driveFileId: uploaded.fileId,
        localMediaId: slideLocalId,
        fileName,
        fileSizeMB: sizeMB,
        mimeType: mime,
        isEncrypted: shouldEncrypt || undefined,
      };
      uploadedCount += 1;
      onProgress?.({
        current: p + 1,
        total: pendingIndices.length,
        fileName,
        pct: Math.round(((p + 1) / pendingIndices.length) * 100),
        phase: 'uploading',
      });
    } catch {
      failedCount += 1;
    }
  }

  const totalArchivedMB = nextSlides.reduce((sum, s) => sum + (s.fileSizeMB || 0), 0);
  const anySlideEncrypted = nextSlides.some((s) => Boolean(s.isEncrypted));
  const updatedItem: SavedItem = {
    ...item,
    mediaItems: nextSlides,
    driveFolderId: itemSubfolderId || item.driveFolderId,
    fileSizeMB: totalArchivedMB > 0 ? +totalArchivedMB.toFixed(2) : item.fileSizeMB,
    isEncrypted: anySlideEncrypted ? true : item.isEncrypted,
  };

  onProgress?.({
    current: pendingIndices.length,
    total: pendingIndices.length,
    fileName: baseTitle,
    pct: 100,
    phase: 'uploading',
  });

  return {
    updatedItem,
    uploadedCount,
    failedCount,
    driveFolderId: resolvedFolderId,
  };
}

async function deleteDriveResourceWithRetry(
  fileId: string,
  userId?: string | null,
  initialToken?: string | null
): Promise<string | null> {
  let token = initialToken || getDriveToken(userId) || (await refreshDriveTokenFromServer(userId));
  if (!token) return null;
  try {
    await deleteDriveFile(fileId, token);
    return token;
  } catch (err) {
    if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
      const renewed = await refreshDriveTokenFromServer(userId);
      if (renewed) {
        token = renewed;
        try {
          await deleteDriveFile(fileId, token);
        } catch {
          // Ignore second failure
        }
        return token;
      }
    }
    return null;
  }
}

export async function removeBoardDriveFolder(
  driveFolderId?: string,
  userId?: string | null,
  fallback?: { folderName?: string; isPrivate?: boolean }
): Promise<void> {
  if (driveFolderId) {
    await deleteDriveResourceWithRetry(driveFolderId, userId);
    return;
  }
  if (!userId || !fallback?.folderName?.trim()) return;
  let token = getDriveToken(userId) || (await refreshDriveTokenFromServer(userId));
  if (!token) return;
  try {
    const foundId = await findPinoraSubfolderId(
      token,
      userId,
      fallback.folderName,
      Boolean(fallback.isPrivate)
    );
    if (foundId) {
      await deleteDriveResourceWithRetry(foundId, userId, token);
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
      const renewed = await refreshDriveTokenFromServer(userId);
      if (renewed) {
        token = renewed;
        try {
          const foundId = await findPinoraSubfolderId(
            token,
            userId,
            fallback.folderName,
            Boolean(fallback.isPrivate)
          );
          if (foundId) {
            await deleteDriveResourceWithRetry(foundId, userId, token);
          }
        } catch {
          // Ignore second failure
        }
      }
    }
  }
}

export async function removeMediaAssets(item: SavedItem, userId?: string | null): Promise<void> {
  if (item.localMediaId) {
    await deleteLocalBlob(item.localMediaId);
  }
  const driveIdsToDelete = getAllItemDriveFileIds(item);
  if (item.mediaItems && item.mediaItems.length > 0) {
    for (const m of item.mediaItems) {
      if (m.localMediaId) {
        await deleteLocalBlob(m.localMediaId);
      }
    }
  }
  for (const fileId of driveIdsToDelete) {
    await deleteLocalBlob(`drive_${fileId}`);
  }
  if (item.driveFolderId || driveIdsToDelete.length > 0) {
    let driveToken: string | null =
      getDriveToken(userId) || (await refreshDriveTokenFromServer(userId));
    if (item.driveFolderId && driveToken) {
      driveToken = await deleteDriveResourceWithRetry(item.driveFolderId, userId, driveToken);
    } else if (driveToken) {
      for (const fileId of driveIdsToDelete) {
        if (driveToken) {
          driveToken = await deleteDriveResourceWithRetry(fileId, userId, driveToken);
        }
      }
    }
  }
  if (item.storagePath && supabase) {
    await supabase.storage.from(MEDIA_BUCKET).remove([item.storagePath]);
  }
}

export async function appendStudioFilesToItem(
  item: SavedItem,
  files: File[],
  userId?: string | null,
  driveFolder?: { folderName?: string; folderId?: string; isPrivate?: boolean }
): Promise<{ updatedItem: SavedItem; boardDriveFolderId?: string }> {
  if (files.length === 0) return { updatedItem: item, boardDriveFolderId: driveFolder?.folderId };

  let resolvedBoardFolderId = driveFolder?.folderId;
  let itemSubfolderId = item.driveFolderId;
  let driveToken: string | null = userId
    ? getDriveToken(userId) || (await refreshDriveTokenFromServer(userId))
    : null;

  if (driveToken && userId) {
    try {
      const parentId = driveFolder?.folderName
        ? await getOrCreatePinoraSubfolder(
            driveToken,
            userId,
            driveFolder.folderName,
            resolvedBoardFolderId,
            Boolean(driveFolder.isPrivate)
          )
        : driveFolder?.isPrivate
        ? await getOrCreatePinoraVaultFolder(driveToken, userId)
        : await getOrCreatePinoraFolder(driveToken, userId);
      if (!resolvedBoardFolderId && driveFolder?.folderName) {
        resolvedBoardFolderId = parentId;
      }
      const hadSubfolder = Boolean(itemSubfolderId);
      itemSubfolderId = await getOrCreateChildFolder(
        driveToken,
        parentId,
        item.title || 'Studio OS',
        itemSubfolderId
      );
      if (!hadSubfolder && itemSubfolderId) {
        const existingIds = getAllItemDriveFileIds(item);
        for (const fid of existingIds) {
          await moveDriveItemToParent(fid, itemSubfolderId, driveToken);
        }
      }
    } catch {
      driveToken = null;
    }
  }

  const existingSlides: ExtractedMediaItem[] = (
    item.mediaItems && item.mediaItems.length > 0
      ? [...item.mediaItems]
      : [
          {
            url: item.url || '',
            kind:
              item.type === 'video'
                ? 'video'
                : item.type === 'image'
                ? 'image'
                : isAudioItem(item)
                ? 'audio'
                : 'file',
            thumb: item.thumbnail,
            title: item.fileName || item.title,
            driveFileId: item.driveFileId,
            localMediaId: item.localMediaId,
            fileName: item.fileName || item.title,
            fileSizeMB: item.fileSizeMB,
            mimeType: item.mimeType,
          },
        ]
  );

  const addedSlides: ExtractedMediaItem[] = [];
  const shouldEncrypt = Boolean(driveFolder?.isPrivate && hasActiveVaultKey());
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const kindInfo = classifyFile(file);
    const localId = `${item.id}_studio_${Date.now()}_${i}`;
    const storageFile = shouldEncrypt ? await encryptFileForVault(file) : file;
    await saveLocalBlob(localId, storageFile);

    let thumb: string | undefined;
    if (kindInfo === 'image') {
      thumb = (await generateImageThumbnail(file)) || undefined;
    } else if (kindInfo === 'video') {
      const poster = await generateVideoPoster(file);
      thumb = poster.thumbnail || undefined;
    }

    let driveFileId: string | undefined;
    if (driveToken && userId && itemSubfolderId) {
      try {
        const uploaded = await uploadFileToGoogleDrive(
          storageFile,
          driveToken,
          userId,
          undefined,
          driveFolder?.folderName,
          resolvedBoardFolderId,
          driveFolder?.isPrivate,
          itemSubfolderId
        );
        driveFileId = uploaded.fileId;
      } catch {
        // Keep local copy even if Drive upload fails
      }
    }

    const sizeMB = +(file.size / (1024 * 1024)).toFixed(2);
    const extMatch = file.name.match(/\.([a-z0-9]{1,6})$/i);
    addedSlides.push({
      url: '',
      kind:
        kindInfo === 'video'
          ? 'video'
          : kindInfo === 'image'
          ? 'image'
          : kindInfo === 'audio' || file.type.startsWith('audio/')
          ? 'audio'
          : 'file',
      ext: extMatch?.[1]?.toLowerCase(),
      thumb,
      title: file.name,
      driveFileId,
      localMediaId: localId,
      fileName: file.name,
      fileSizeMB: sizeMB,
      mimeType: file.type || 'application/octet-stream',
      isEncrypted: shouldEncrypt || undefined,
    });
  }

  const nextSlides = [...existingSlides, ...addedSlides];
  const totalMB = nextSlides.reduce((sum, s) => sum + (s.fileSizeMB || 0), 0);

  const updatedItem: SavedItem = {
    ...item,
    mediaItems: nextSlides,
    driveFolderId: itemSubfolderId || item.driveFolderId,
    thumbnail: item.thumbnail || addedSlides.find((s) => s.thumb)?.thumb,
    fileSizeMB: totalMB > 0 ? +totalMB.toFixed(2) : item.fileSizeMB,
    isEncrypted: shouldEncrypt ? true : item.isEncrypted,
  };

  return { updatedItem, boardDriveFolderId: resolvedBoardFolderId };
}

/**
 * Synchronizes client-side AES-256-GCM encryption for an item's Drive + IndexedDB files
 * whenever the item moves between Public and Private Vault scopes (or upgrades legacy private files).
 */
export async function syncItemEncryptionForPrivacyScope(
  item: SavedItem,
  targetIsPrivate: boolean,
  userId: string,
  driveFolder?: { folderName?: string; folderId?: string }
): Promise<{ updatedItem: SavedItem; changed: boolean; driveFolderId?: string }> {
  if (!hasActiveVaultKey()) {
    return { updatedItem: item, changed: false, driveFolderId: driveFolder?.folderId };
  }

  let driveToken = getDriveToken(userId) || (await refreshDriveTokenFromServer(userId));
  if (!driveToken) {
    return { updatedItem: item, changed: false, driveFolderId: driveFolder?.folderId };
  }

  let resolvedBoardFolderId = driveFolder?.folderId;
  let changed = false;

  const transformSingleFile = async (
    driveFileId: string | undefined,
    localMediaId: string | undefined,
    fallbackName: string,
    fallbackMime: string,
    explicitParentFolderId?: string
  ): Promise<{ newDriveFileId?: string; newEncrypted?: boolean; didChange: boolean }> => {
    if (!driveFileId && !localMediaId) return { didChange: false };

    const driveCacheKey = driveFileId ? `drive_${driveFileId}` : undefined;
    const primaryCacheKey = localMediaId || driveCacheKey;
    let rawBlob: Blob | null = null;
    if (primaryCacheKey) rawBlob = await getLocalBlob(primaryCacheKey);
    if (!rawBlob && driveCacheKey && driveCacheKey !== primaryCacheKey) {
      rawBlob = await getLocalBlob(driveCacheKey);
    }
    if (!rawBlob && driveFileId && driveToken) {
      try {
        rawBlob = await fetchDriveFileBlob(driveFileId, driveToken);
      } catch (err) {
        if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
          const renewed = await refreshDriveTokenFromServer(userId);
          if (renewed) {
            driveToken = renewed;
            rawBlob = await fetchDriveFileBlob(driveFileId, driveToken).catch(() => null);
          }
        }
      }
    }
    if (!rawBlob) return { didChange: false };

    const alreadyEncrypted = await isEncryptedVaultBlob(rawBlob);
    if (targetIsPrivate && alreadyEncrypted) {
      return { newDriveFileId: driveFileId, newEncrypted: true, didChange: false };
    }
    if (!targetIsPrivate && !alreadyEncrypted) {
      return { newDriveFileId: driveFileId, newEncrypted: false, didChange: false };
    }

    let nextFile: File;
    if (targetIsPrivate) {
      const srcFile = new File([rawBlob], fallbackName || 'file', {
        type: rawBlob.type || fallbackMime || 'application/octet-stream',
      });
      nextFile = await encryptFileForVault(srcFile);
    } else {
      const dec = await decryptVaultBlobIfNeeded(rawBlob);
      nextFile = new File([dec.blob], dec.fileName || fallbackName || 'file', {
        type: dec.mimeType || fallbackMime || 'application/octet-stream',
      });
    }

    let newDriveId = driveFileId;
    if (driveFileId && driveToken) {
      try {
        const uploaded = await uploadFileToGoogleDrive(
          nextFile,
          driveToken,
          userId,
          undefined,
          driveFolder?.folderName,
          resolvedBoardFolderId,
          targetIsPrivate,
          explicitParentFolderId
        );
        newDriveId = uploaded.fileId;
        if (uploaded.folderId && !resolvedBoardFolderId) {
          resolvedBoardFolderId = uploaded.folderId;
        }
        // Remove old unencrypted/encrypted Drive file once replacement succeeds
        if (newDriveId && newDriveId !== driveFileId) {
          await deleteDriveResourceWithRetry(driveFileId, userId, driveToken);
          await deleteLocalBlob(`drive_${driveFileId}`);
        }
      } catch {
        return { didChange: false };
      }
    }

    if (primaryCacheKey) {
      await saveLocalBlob(primaryCacheKey, nextFile);
    }
    if (newDriveId) {
      await saveLocalBlob(`drive_${newDriveId}`, nextFile);
    }

    return {
      newDriveFileId: newDriveId,
      newEncrypted: targetIsPrivate,
      didChange: true,
    };
  };

  let nextItem: SavedItem = { ...item };

  if (item.mediaItems && item.mediaItems.length > 0) {
    const nextSlides = [...item.mediaItems];
    const sharedMainId = item.driveFileId;
    let updatedSharedMainId = item.driveFileId;
    for (let i = 0; i < nextSlides.length; i++) {
      const s = nextSlides[i];
      const res = await transformSingleFile(
        s.driveFileId,
        s.localMediaId,
        s.fileName || s.title || `${item.title}_${i + 1}`,
        s.mimeType || 'application/octet-stream',
        item.driveFolderId
      );
      if (res.didChange) {
        changed = true;
        if (sharedMainId && s.driveFileId === sharedMainId && res.newDriveFileId) {
          updatedSharedMainId = res.newDriveFileId;
        }
        nextSlides[i] = {
          ...s,
          driveFileId: res.newDriveFileId ?? s.driveFileId,
          isEncrypted: res.newEncrypted || undefined,
        };
      }
    }
    if (changed) {
      nextItem = {
        ...nextItem,
        driveFileId: updatedSharedMainId,
        mediaItems: nextSlides,
        isEncrypted: targetIsPrivate || undefined,
      };
    }
  } else if (item.driveFileId || item.localMediaId) {
    const res = await transformSingleFile(
      item.driveFileId,
      item.localMediaId,
      item.fileName || item.title || 'file',
      item.mimeType || 'application/octet-stream',
      item.driveFolderId
    );
    if (res.didChange) {
      changed = true;
      nextItem = {
        ...nextItem,
        driveFileId: res.newDriveFileId ?? item.driveFileId,
        isEncrypted: res.newEncrypted || undefined,
      };
    }
  }

  return { updatedItem: nextItem, changed, driveFolderId: resolvedBoardFolderId };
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
