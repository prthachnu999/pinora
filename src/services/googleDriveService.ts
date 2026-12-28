// Google Drive API (drive.file scope) — Resumable Upload & Cross-Device Playback
// Stores Pinora media files in the user's own Google Drive ("Pinora Media" folder)
// No 50 MB limit — supports large videos (200 MB, 500 MB, multi-GB) up to user's Drive quota!

import { supabase } from '../lib/supabase';

const TOKEN_STORAGE_KEY = 'pinora_gdrive_token_v1';
const FOLDER_STORAGE_KEY = 'pinora_gdrive_folder_v1';
const PINORA_FOLDER_NAME = 'Pinora Media';
export const PRIVATE_VAULT_FOLDER_NAME = '.vault';
export const LOOSE_DRIVE_FOLDER_NAME = 'หน้าหลัก (นอกบอร์ด)';
const subfolderCache = new Map<string, string>();

interface StoredToken {
  userId: string;
  accessToken: string;
  savedAt: number;
}

export interface DriveQuotaInfo {
  usageMB: number;
  limitMB: number;
  percent: number;
  isUnlimited: boolean;
}

let inFlightRefresh: Promise<string | null> | null = null;

export function saveDriveToken(userId: string, accessToken: string): void {
  if (!userId || !accessToken) return;
  try {
    const payload: StoredToken = { userId, accessToken, savedAt: Date.now() };
    window.localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage error
  }
}

export function getDriveToken(userId?: string | null): string | null {
  if (!userId) return null;
  try {
    const raw = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredToken;
    if (parsed.userId !== userId || !parsed.accessToken) return null;
    // Google OAuth access tokens typically live 60 minutes; treat > 55m as needing refresh
    if (Date.now() - parsed.savedAt > 55 * 60 * 1000) {
      return null;
    }
    return parsed.accessToken;
  } catch {
    return null;
  }
}

export function clearDriveToken(): void {
  subfolderCache.clear();
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(FOLDER_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export async function saveDriveRefreshToken(userId: string, refreshToken: string): Promise<void> {
  if (!supabase || !userId || !refreshToken) return;
  try {
    await supabase.from('pinora_drive_tokens').upsert(
      {
        user_id: userId,
        refresh_token: refreshToken,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
  } catch {
    // Table may not be created yet; fail silently
  }
}

export async function clearDriveRefreshToken(userId: string): Promise<void> {
  if (!supabase || !userId) return;
  try {
    await supabase.from('pinora_drive_tokens').delete().eq('user_id', userId);
  } catch {
    // Ignore cleanup errors
  }
}

export async function refreshDriveTokenFromServer(userId?: string | null): Promise<string | null> {
  if (!supabase || !userId) return null;
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    try {
      const { data, error } = await supabase.functions.invoke('refresh-google-drive-token', {
        method: 'POST',
      });
      if (error || !data?.access_token) return null;
      const accessToken = String(data.access_token);
      saveDriveToken(userId, accessToken);
      return accessToken;
    } catch {
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

export async function getOrCreatePinoraFolder(accessToken: string, userId: string): Promise<string> {
  // Check cached folder ID for this user
  try {
    const raw = window.localStorage.getItem(FOLDER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { userId: string; folderId: string };
      if (parsed.userId === userId && parsed.folderId) {
        return parsed.folderId;
      }
    }
  } catch {
    // Ignore
  }

  // Search existing "Pinora Media" folder created by this app
  const q = encodeURIComponent(
    `name = '${PINORA_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (searchRes.status === 401 || searchRes.status === 403) {
    clearDriveToken();
    throw new Error('DRIVE_AUTH_EXPIRED');
  }

  if (searchRes.ok) {
    const data = (await searchRes.json()) as { files?: { id: string }[] };
    if (data.files && data.files.length > 0) {
      const folderId = data.files[0].id;
      try {
        window.localStorage.setItem(FOLDER_STORAGE_KEY, JSON.stringify({ userId, folderId }));
      } catch {
        // Ignore
      }
      return folderId;
    }
  }

  // Create new "Pinora Media" folder
  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: PINORA_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });

  if (!createRes.ok) {
    if (createRes.status === 401 || createRes.status === 403) {
      clearDriveToken();
      throw new Error('DRIVE_AUTH_EXPIRED');
    }
    throw new Error(`สร้างโฟลเดอร์ Google Drive ไม่สำเร็จ (${createRes.status})`);
  }

  const created = (await createRes.json()) as { id: string };
  try {
    window.localStorage.setItem(
      FOLDER_STORAGE_KEY,
      JSON.stringify({ userId, folderId: created.id })
    );
  } catch {
    // Ignore
  }
  return created.id;
}

function sanitizeDriveFolderName(name: string): string {
  return name.replace(/[\\/]/g, '-').trim() || LOOSE_DRIVE_FOLDER_NAME;
}

export async function getOrCreatePinoraVaultFolder(
  accessToken: string,
  userId: string
): Promise<string> {
  return getOrCreatePinoraSubfolder(accessToken, userId, PRIVATE_VAULT_FOLDER_NAME, undefined, false);
}

export async function getOrCreatePinoraSubfolder(
  accessToken: string,
  userId: string,
  subfolderName: string,
  existingFolderId?: string,
  isPrivate = false
): Promise<string> {
  const cleanName = sanitizeDriveFolderName(subfolderName);
  const cacheKey = `${userId}:${isPrivate ? 'vault' : 'root'}:${cleanName}`;

  if (existingFolderId) {
    subfolderCache.set(cacheKey, existingFolderId);
    return existingFolderId;
  }

  const cached = subfolderCache.get(cacheKey);
  if (cached) return cached;

  const parentId = isPrivate
    ? await getOrCreatePinoraVaultFolder(accessToken, userId)
    : await getOrCreatePinoraFolder(accessToken, userId);
  const escapedName = cleanName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name = '${escapedName}' and '${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (searchRes.status === 401 || searchRes.status === 403) {
    clearDriveToken();
    throw new Error('DRIVE_AUTH_EXPIRED');
  }

  if (searchRes.ok) {
    const data = (await searchRes.json()) as { files?: { id: string }[] };
    if (data.files && data.files.length > 0) {
      const id = data.files[0].id;
      subfolderCache.set(cacheKey, id);
      return id;
    }
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: cleanName,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    }),
  });

  if (!createRes.ok) {
    if (createRes.status === 401 || createRes.status === 403) {
      clearDriveToken();
      throw new Error('DRIVE_AUTH_EXPIRED');
    }
    return parentId;
  }

  const created = (await createRes.json()) as { id: string };
  subfolderCache.set(cacheKey, created.id);
  return created.id;
}

export async function findPinoraSubfolderId(
  accessToken: string,
  userId: string,
  subfolderName: string,
  isPrivate = false
): Promise<string | null> {
  const cleanName = sanitizeDriveFolderName(subfolderName);
  const parentId = isPrivate
    ? await getOrCreatePinoraVaultFolder(accessToken, userId)
    : await getOrCreatePinoraFolder(accessToken, userId);
  const escapedName = cleanName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name = '${escapedName}' and '${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (searchRes.status === 401 || searchRes.status === 403) {
    clearDriveToken();
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!searchRes.ok) return null;
  const data = (await searchRes.json()) as { files?: { id: string }[] };
  const foundId = data.files?.[0]?.id || null;
  return foundId && foundId !== parentId ? foundId : null;
}

export async function getOrCreateChildFolder(
  accessToken: string,
  parentFolderId: string,
  folderName: string,
  existingFolderId?: string
): Promise<string> {
  if (existingFolderId) return existingFolderId;
  const cleanName = sanitizeDriveFolderName(folderName);
  const cacheKey = `child:${parentFolderId}:${cleanName}`;
  const cached = subfolderCache.get(cacheKey);
  if (cached) return cached;

  const escapedName = cleanName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name = '${escapedName}' and '${parentFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (searchRes.status === 401 || searchRes.status === 403) {
    clearDriveToken();
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (searchRes.ok) {
    const data = (await searchRes.json()) as { files?: { id: string }[] };
    if (data.files && data.files.length > 0) {
      const id = data.files[0].id;
      subfolderCache.set(cacheKey, id);
      return id;
    }
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: cleanName,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentFolderId],
    }),
  });
  if (!createRes.ok) {
    if (createRes.status === 401 || createRes.status === 403) {
      clearDriveToken();
      throw new Error('DRIVE_AUTH_EXPIRED');
    }
    return parentFolderId;
  }
  const created = (await createRes.json()) as { id: string };
  subfolderCache.set(cacheKey, created.id);
  return created.id;
}

export async function moveDriveItemToParent(
  itemId: string,
  targetParentId: string,
  accessToken: string
): Promise<boolean> {
  if (!itemId || !targetParentId || itemId === targetParentId) return false;
  try {
    const metaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(itemId)}?fields=parents`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!metaRes.ok) return false;
    const meta = (await metaRes.json()) as { parents?: string[] };
    const prevParents = (meta.parents || []).filter((p) => p !== targetParentId);
    if (meta.parents?.includes(targetParentId) && prevParents.length === 0) {
      return true;
    }
    const params = new URLSearchParams({ addParents: targetParentId });
    if (prevParents.length > 0) {
      params.set('removeParents', prevParents.join(','));
    }
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(itemId)}?${params.toString()}`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (res.ok) subfolderCache.clear();
    return res.ok;
  } catch {
    return false;
  }
}

export async function moveDriveFolderScope(
  folderId: string,
  accessToken: string,
  userId: string,
  isPrivate: boolean
): Promise<boolean> {
  if (!folderId) return false;
  try {
    const targetParentId = isPrivate
      ? await getOrCreatePinoraVaultFolder(accessToken, userId)
      : await getOrCreatePinoraFolder(accessToken, userId);
    if (folderId === targetParentId) return true;
    const metaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=parents`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!metaRes.ok) return false;
    const meta = (await metaRes.json()) as { parents?: string[] };
    const prevParents = (meta.parents || []).filter((p) => p !== targetParentId);
    if (meta.parents?.includes(targetParentId) && prevParents.length === 0) {
      return true;
    }
    const params = new URLSearchParams({ addParents: targetParentId });
    if (prevParents.length > 0) {
      params.set('removeParents', prevParents.join(','));
    }
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?${params.toString()}`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (res.ok) {
      subfolderCache.clear();
    }
    return res.ok;
  } catch {
    return false;
  }
}

export async function moveDriveFileToSubfolder(
  fileId: string,
  accessToken: string,
  userId: string,
  targetSubfolderName?: string,
  existingTargetFolderId?: string,
  isPrivate = false
): Promise<string | null> {
  try {
    const targetFolderId = targetSubfolderName
      ? await getOrCreatePinoraSubfolder(
          accessToken,
          userId,
          targetSubfolderName,
          existingTargetFolderId,
          isPrivate
        )
      : isPrivate
      ? await getOrCreatePinoraVaultFolder(accessToken, userId)
      : await getOrCreatePinoraFolder(accessToken, userId);
    const metaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=parents`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!metaRes.ok) return targetFolderId;
    const meta = (await metaRes.json()) as { parents?: string[] };
    const prevParents = (meta.parents || []).filter((p) => p !== targetFolderId);
    if (meta.parents?.includes(targetFolderId) && prevParents.length === 0) {
      return targetFolderId;
    }
    const params = new URLSearchParams({ addParents: targetFolderId });
    if (prevParents.length > 0) {
      params.set('removeParents', prevParents.join(','));
    }
    await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${params.toString()}`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    return targetFolderId;
  } catch {
    return null;
  }
}

export async function renameDriveFolder(
  folderId: string,
  newName: string,
  accessToken: string
): Promise<boolean> {
  if (!folderId || !newName.trim()) return false;
  try {
    const cleanName = sanitizeDriveFolderName(newName);
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: cleanName }),
      }
    );
    if (res.ok) {
      subfolderCache.clear();
    }
    return res.ok;
  } catch {
    return false;
  }
}

const DEFAULT_DRIVE_FOLDER_COLOR = '#5f6368';

export async function setDriveFolderColor(
  folderId: string,
  colorHex: string | undefined,
  accessToken: string
): Promise<boolean> {
  if (!folderId) return false;
  try {
    const folderColorRgb =
      colorHex && /^#[0-9a-fA-F]{6}$/.test(colorHex) ? colorHex : DEFAULT_DRIVE_FOLDER_COLOR;
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ folderColorRgb }),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Resumable upload to Google Drive with real-time byte progress (supports 200 MB / multi-GB files!)
 */
export async function uploadFileToGoogleDrive(
  file: File,
  accessToken: string,
  userId: string,
  onProgress?: (pct: number, loadedMB: number, totalMB: number) => void,
  subfolderName?: string,
  existingFolderId?: string,
  isPrivate = false,
  explicitParentFolderId?: string
): Promise<{ fileId: string; folderId: string }> {
  const folderId = explicitParentFolderId
    ? explicitParentFolderId
    : subfolderName
    ? await getOrCreatePinoraSubfolder(accessToken, userId, subfolderName, existingFolderId, isPrivate)
    : isPrivate
    ? await getOrCreatePinoraVaultFolder(accessToken, userId)
    : await getOrCreatePinoraFolder(accessToken, userId);

  // Step 1: Initiate resumable upload session
  const initRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': file.type || 'application/octet-stream',
        'X-Upload-Content-Length': String(file.size),
      },
      body: JSON.stringify({
        name: file.name,
        parents: [folderId],
      }),
    }
  );

  if (initRes.status === 401 || initRes.status === 403) {
    clearDriveToken();
    throw new Error('DRIVE_AUTH_EXPIRED');
  }

  if (!initRes.ok) {
    throw new Error(`เริ่มอัปโหลดขึ้น Google Drive ไม่สำเร็จ (${initRes.status})`);
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('ไม่ได้รับลิงก์อัปโหลดจาก Google Drive');
  }

  // Step 2: Chunked Resumable Upload (8 MB chunks for >8 MB files with auto-retry & resume!)
  // Must be a multiple of 256 KB per Google Drive Resumable Upload spec.
  const CHUNK_SIZE = 8 * 1024 * 1024;
  const totalSize = file.size;
  const totalMB = +(totalSize / (1024 * 1024)).toFixed(1);
  const contentType = file.type || 'application/octet-stream';

  const sendChunk = (
    chunk: Blob,
    start: number,
    end: number,
    isSingleRequest: boolean
  ): Promise<{ status: number; fileId?: string; nextOffset?: number }> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl, true);
      xhr.setRequestHeader('Content-Type', contentType);
      if (!isSingleRequest && totalSize > 0) {
        xhr.setRequestHeader('Content-Range', `bytes ${start}-${end - 1}/${totalSize}`);
      }

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && onProgress) {
          const uploadedTotal = Math.min(totalSize, start + ev.loaded);
          const pct =
            totalSize > 0
              ? Math.min(99, Math.round((uploadedTotal / totalSize) * 100))
              : 50;
          onProgress(pct, +(uploadedTotal / (1024 * 1024)).toFixed(1), totalMB);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const parsed = JSON.parse(xhr.responseText) as { id?: string };
            if (parsed.id) {
              onProgress?.(100, totalMB, totalMB);
              resolve({ status: xhr.status, fileId: parsed.id });
              return;
            }
          } catch {
            // Fall through
          }
          reject(new Error('ตอบกลับจาก Google Drive ไม่สมบูรณ์'));
        } else if (xhr.status === 308) {
          // Resume Incomplete — check Range header if provided
          let nextOffset = end;
          const rangeHeader = xhr.getResponseHeader('Range');
          if (rangeHeader) {
            const match = rangeHeader.match(/bytes=0-(\d+)/);
            if (match) nextOffset = Number(match[1]) + 1;
          }
          resolve({ status: 308, nextOffset });
        } else if (xhr.status === 401 || xhr.status === 403) {
          clearDriveToken();
          reject(new Error('DRIVE_AUTH_EXPIRED'));
        } else {
          reject(new Error(`อัปโหลดขึ้น Google Drive ไม่สำเร็จ (${xhr.status})`));
        }
      };

      xhr.onerror = () => reject(new Error('NETWORK_CHUNK_ERROR'));
      xhr.ontimeout = () => reject(new Error('NETWORK_CHUNK_ERROR'));
      xhr.send(chunk);
    });

  const queryResumeOffset = async (): Promise<number | null> => {
    try {
      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Range': `bytes */${totalSize}` },
      });
      if (res.status === 308) {
        const rangeHeader = res.headers.get('Range');
        if (!rangeHeader) return 0;
        const match = rangeHeader.match(/bytes=0-(\d+)/);
        return match ? Number(match[1]) + 1 : 0;
      }
      return null;
    } catch {
      return null;
    }
  };

  let fileId = '';
  if (totalSize <= CHUNK_SIZE) {
    const res = await sendChunk(file, 0, totalSize, true);
    if (!res.fileId) throw new Error('ตอบกลับจาก Google Drive ไม่สมบูรณ์');
    fileId = res.fileId;
  } else {
    let offset = 0;
    let retries = 0;
    const MAX_RETRIES = 3;

    while (offset < totalSize) {
      const end = Math.min(offset + CHUNK_SIZE, totalSize);
      const chunk = file.slice(offset, end);
      try {
        const res = await sendChunk(chunk, offset, end, false);
        retries = 0;
        if (res.fileId) {
          fileId = res.fileId;
          break;
        }
        offset = res.nextOffset ?? end;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'DRIVE_AUTH_EXPIRED') throw err;
        if (retries < MAX_RETRIES) {
          retries += 1;
          await new Promise((r) => window.setTimeout(r, 900 * retries));
          const serverOffset = await queryResumeOffset();
          if (serverOffset !== null) {
            offset = serverOffset;
          }
          continue;
        }
        throw new Error(
          msg === 'NETWORK_CHUNK_ERROR'
            ? 'เชื่อมต่อ Google Drive ขาดหายระหว่างอัปโหลด กรุณาลองใหม่'
            : msg || 'อัปโหลดขึ้น Google Drive ไม่สำเร็จ'
        );
      }
    }
    if (!fileId) throw new Error('ตอบกลับจาก Google Drive ไม่สมบูรณ์');
  }

  return { fileId, folderId };
}

export async function fetchDriveFileBlob(
  fileId: string,
  accessToken: string,
  onProgress?: (pct: number, loadedMB: number, totalMB: number) => void,
  signal?: AbortSignal,
  expectedSizeBytes?: number
): Promise<Blob | null> {
  try {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal,
      }
    );
    if (res.status === 401 || res.status === 403) {
      clearDriveToken();
      throw new Error('DRIVE_AUTH_EXPIRED');
    }
    if (!res.ok) return null;

    const headerLen = Number(res.headers.get('content-length') || 0);
    const totalBytes = headerLen > 0 ? headerLen : expectedSizeBytes || 0;
    const contentType = res.headers.get('content-type') || 'application/octet-stream';

    if (!res.body || !onProgress) {
      return await res.blob();
    }

    const reader = res.body.getReader();
    const chunks: BlobPart[] = [];
    let received = 0;
    let lastReport = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        const now = performance.now();
        if (now - lastReport >= 120) {
          lastReport = now;
          const loadedMB = +(received / (1024 * 1024)).toFixed(1);
          const totalMB = +(Math.max(totalBytes, received) / (1024 * 1024)).toFixed(1);
          const pct = totalBytes > 0 ? Math.min(99, Math.round((received / totalBytes) * 100)) : 0;
          onProgress(pct, loadedMB, totalMB);
        }
      }
    }

    const finalMB = +(received / (1024 * 1024)).toFixed(1);
    onProgress(100, finalMB, finalMB);
    return new Blob(chunks, { type: contentType });
  } catch (err) {
    if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
      throw err;
    }
    return null;
  }
}

export async function deleteDriveFile(fileId: string, accessToken: string): Promise<boolean> {
  if (!fileId) return true;
  try {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (res.status === 401) {
      clearDriveToken();
      throw new Error('DRIVE_AUTH_EXPIRED');
    }
    if (res.ok || res.status === 404) {
      subfolderCache.clear();
      return true;
    }
    return false;
  } catch (err) {
    if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
      throw err;
    }
    return false;
  }
}

export async function fetchDriveQuota(accessToken: string): Promise<DriveQuotaInfo | null> {
  try {
    const res = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=storageQuota',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (res.status === 401 || res.status === 403) {
      clearDriveToken();
      return null;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as {
      storageQuota?: { usage?: string; limit?: string };
    };
    const usageBytes = Number(data.storageQuota?.usage || 0);
    const limitBytes = Number(data.storageQuota?.limit || 0);
    const usageMB = usageBytes / (1024 * 1024);
    if (!limitBytes) {
      return { usageMB, limitMB: 0, percent: 0, isUnlimited: true };
    }
    const limitMB = limitBytes / (1024 * 1024);
    const percent = Math.min(100, Math.max(usageMB > 0 ? 1 : 0, Math.round((usageMB / limitMB) * 100)));
    return { usageMB, limitMB, percent, isUnlimited: false };
  } catch {
    return null;
  }
}

export interface DriveFileSummary {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  createdTime?: string;
  thumbnailLink?: string;
  videoDurationMillis?: number;
  parentFolderId?: string;
  parentFolderName?: string;
  isPrivate?: boolean;
}

/**
 * Lists all non-trashed files created by Pinora in Google Drive (drive.file scope),
 * along with their board subfolder name inside "Pinora Media" (or "Pinora Media/.vault") if organized.
 */
export async function listPinoraDriveFiles(accessToken: string): Promise<DriveFileSummary[]> {
  const folderInfoById = new Map<string, { name: string; parents: string[] }>();
  let vaultFolderId: string | undefined;
  try {
    const fq = encodeURIComponent(
      "trashed = false and mimeType = 'application/vnd.google-apps.folder'"
    );
    const folderRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${fq}&fields=files(id,name,parents)&pageSize=200`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (folderRes.ok) {
      const fData = (await folderRes.json()) as {
        files?: { id: string; name?: string; parents?: string[] }[];
      };
      for (const folder of fData.files || []) {
        if (!folder.id || !folder.name || folder.name === PINORA_FOLDER_NAME) continue;
        if (folder.name === PRIVATE_VAULT_FOLDER_NAME) {
          vaultFolderId = folder.id;
          continue;
        }
        folderInfoById.set(folder.id, { name: folder.name, parents: folder.parents || [] });
      }
    }
  } catch {
    // Continue without folder mapping
  }

  const results: DriveFileSummary[] = [];
  let pageToken: string | undefined;

  const q = encodeURIComponent(
    "trashed = false and mimeType != 'application/vnd.google-apps.folder'"
  );
  const fields = encodeURIComponent(
    'nextPageToken,files(id,name,mimeType,size,createdTime,thumbnailLink,videoMediaMetadata,parents)'
  );

  do {
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&orderBy=createdTime%20desc&pageSize=100${
      pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
    }`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (res.status === 401 || res.status === 403) {
      clearDriveToken();
      throw new Error('DRIVE_AUTH_EXPIRED');
    }

    if (!res.ok) {
      throw new Error(`ไม่สามารถอ่านรายการไฟล์จาก Google Drive ได้ (${res.status})`);
    }

    const data = (await res.json()) as {
      nextPageToken?: string;
      files?: {
        id: string;
        name?: string;
        mimeType?: string;
        size?: string;
        createdTime?: string;
        thumbnailLink?: string;
        videoMediaMetadata?: { durationMillis?: string };
        parents?: string[];
      }[];
    };

    for (const f of data.files || []) {
      if (!f.id) continue;
      // Skip client-side encrypted Private Vault files (.pvault) from Drive auto-discovery
      // so locked vault blobs are never imported as loose unencrypted cards.
      if (f.name && f.name.toLowerCase().endsWith('.pvault')) continue;
      const parents = f.parents || [];
      const isDirectVaultChild = Boolean(vaultFolderId && parents.includes(vaultFolderId));
      const matchedParentId = isDirectVaultChild
        ? undefined
        : parents.find((pid) => folderInfoById.has(pid));
      // Walk up nested item subfolders (Pinora Media > [Board] > [ItemSubfolder] > file)
      // so recovered files always map to their top-level Board folder, never creating a phantom board per item subfolder.
      let boardFolderId = matchedParentId;
      let boardFolderInfo = boardFolderId ? folderInfoById.get(boardFolderId) : undefined;
      const visitedFolders = new Set<string>();
      while (boardFolderId && boardFolderInfo && !visitedFolders.has(boardFolderId)) {
        visitedFolders.add(boardFolderId);
        const upperFolderId = boardFolderInfo.parents.find((pid) => folderInfoById.has(pid));
        if (!upperFolderId) break;
        boardFolderId = upperFolderId;
        boardFolderInfo = folderInfoById.get(upperFolderId);
      }
      const isInsideVaultBoard = Boolean(
        vaultFolderId && boardFolderInfo?.parents.includes(vaultFolderId)
      );
      results.push({
        id: f.id,
        name: f.name || 'ไฟล์จาก Google Drive',
        mimeType: f.mimeType || 'application/octet-stream',
        sizeBytes: Number(f.size || 0),
        createdTime: f.createdTime,
        thumbnailLink: f.thumbnailLink,
        videoDurationMillis: f.videoMediaMetadata?.durationMillis
          ? Number(f.videoMediaMetadata.durationMillis)
          : undefined,
        parentFolderId: boardFolderId,
        parentFolderName: boardFolderInfo?.name,
        isPrivate: isDirectVaultChild || isInsideVaultBoard,
      });
    }

    pageToken = data.nextPageToken;
  } while (pageToken && results.length < 500);

  return results;
}

const inFlightThumbLinks = new Map<string, Promise<string | null>>();

/**
 * Fetches a fresh Google Drive thumbnailLink for a single file (deduplicated per fileId).
 */
export async function fetchDriveThumbnailLink(
  fileId: string,
  accessToken: string
): Promise<string | null> {
  if (!fileId || !accessToken) return null;
  const existing = inFlightThumbLinks.get(fileId);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=thumbnailLink`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (res.status === 401 || res.status === 403) {
        clearDriveToken();
        throw new Error('DRIVE_AUTH_EXPIRED');
      }
      if (!res.ok) return null;
      const data = (await res.json()) as { thumbnailLink?: string };
      return data.thumbnailLink || null;
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
        throw err;
      }
      return null;
    } finally {
      inFlightThumbLinks.delete(fileId);
    }
  })();

  inFlightThumbLinks.set(fileId, promise);
  return promise;
}

export interface GoogleSheetTabInfo {
  sheetId: number;
  title: string;
  rowCount?: number;
  columnCount?: number;
}

export interface GoogleSheetDataResult {
  spreadsheetTitle: string;
  tabs: GoogleSheetTabInfo[];
  activeTabTitle: string;
  rows: string[][];
}

export type GoogleSheetsFetchErrorCode =
  | 'AUTH_REQUIRED'
  | 'AUTH_EXPIRED'
  | 'SCOPE_INSUFFICIENT'
  | 'API_DISABLED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'FAILED';

export class GoogleSheetsFetchError extends Error {
  code: GoogleSheetsFetchErrorCode;
  activationUrl?: string;

  constructor(code: GoogleSheetsFetchErrorCode, message: string, activationUrl?: string) {
    super(message);
    this.name = 'GoogleSheetsFetchError';
    this.code = code;
    this.activationUrl = activationUrl;
  }
}

async function parseGoogleSheetsError(res: Response): Promise<GoogleSheetsFetchError> {
  if (res.status === 401) {
    clearDriveToken();
    return new GoogleSheetsFetchError(
      'AUTH_EXPIRED',
      'โทเคน Google หมดอายุ กรุณาเชื่อมต่อใหม่อีกครั้ง'
    );
  }

  let message = `ไม่สามารถโหลดข้อมูล Google Sheets ได้ (${res.status})`;
  let reasonText = '';
  try {
    const body = (await res.json()) as {
      error?: {
        message?: string;
        status?: string;
        errors?: { reason?: string; message?: string }[];
        details?: { reason?: string; metadata?: { activationUrl?: string } }[];
      };
    };
    const err = body?.error;
    if (err?.message) message = err.message;
    const reasons = [
      err?.status || '',
      ...(err?.errors || []).map((e) => e.reason || ''),
      ...(err?.details || []).map((d) => d.reason || ''),
    ];
    reasonText = `${reasons.join(' ')} ${message}`;

    const metaUrl = err?.details?.find((d) => d.metadata?.activationUrl)?.metadata?.activationUrl;
    if (
      res.status === 403 &&
      (reasonText.includes('SERVICE_DISABLED') ||
        reasonText.includes('has not been used in project') ||
        reasonText.includes('Sheets API has not been used'))
    ) {
      const urlMatch = message.match(/https:\/\/console\.(?:developers|cloud)\.google\.com\/[^\s"']+/i);
      return new GoogleSheetsFetchError(
        'API_DISABLED',
        'ยังไม่ได้เปิดใช้งาน Google Sheets API ใน Google Cloud Console ของโปรเจกต์ OAuth นี้',
        metaUrl || urlMatch?.[0]
      );
    }
  } catch {
    // Ignore JSON parse error
  }

  if (res.status === 403) {
    if (
      reasonText.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT') ||
      reasonText.includes('insufficient authentication scopes') ||
      reasonText.includes('insufficientPermissions')
    ) {
      return new GoogleSheetsFetchError(
        'SCOPE_INSUFFICIENT',
        'บัญชีที่เชื่อมต่อยังไม่มีสิทธิ์อ่าน Google Sheets กรุณากดเชื่อมต่อ Google ใหม่ 1 ครั้งเพื่ออนุมัติสิทธิ์อ่านตาราง'
      );
    }
    return new GoogleSheetsFetchError(
      'FORBIDDEN',
      'ไม่มีสิทธิ์เข้าถึงไฟล์ Google Sheets นี้ กรุณาตรวจสอบว่าเชื่อมต่อด้วยบัญชีเจ้าของไฟล์'
    );
  }

  if (res.status === 404) {
    return new GoogleSheetsFetchError('NOT_FOUND', 'ไม่พบไฟล์ Google Sheets นี้ (อาจถูกลบหรือย้าย)');
  }

  return new GoogleSheetsFetchError('FAILED', message);
}

/**
 * Fetches metadata (sheet tabs) and cell values (first 200 rows, up to col AZ) from a
 * private Google Sheet using the user's OAuth2 access token (spreadsheets.readonly scope).
 */
export async function fetchGoogleSheetData(
  spreadsheetId: string,
  accessToken: string,
  requestedTabTitle?: string
): Promise<GoogleSheetDataResult> {
  if (!accessToken) {
    throw new GoogleSheetsFetchError(
      'AUTH_REQUIRED',
      'กรุณาเชื่อมต่อบัญชี Google เพื่อดูตารางคำตอบจาก Google Sheets'
    );
  }

  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=properties.title,sheets.properties(sheetId,title,gridProperties)`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!metaRes.ok) {
    throw await parseGoogleSheetsError(metaRes);
  }

  const meta = (await metaRes.json()) as {
    properties?: { title?: string };
    sheets?: {
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }[];
  };

  const tabs: GoogleSheetTabInfo[] = (meta.sheets || [])
    .map((s) => s.properties)
    .filter((p): p is NonNullable<typeof p> => Boolean(p?.title))
    .map((p) => ({
      sheetId: p.sheetId ?? 0,
      title: p.title!,
      rowCount: p.gridProperties?.rowCount,
      columnCount: p.gridProperties?.columnCount,
    }));

  const activeTabTitle =
    requestedTabTitle && tabs.some((t) => t.title === requestedTabTitle)
      ? requestedTabTitle
      : tabs[0]?.title || 'Sheet1';

  const escapedTitle = activeTabTitle.replace(/'/g, "''");
  const range = encodeURIComponent(`'${escapedTitle}'!A1:AZ200`);
  const valuesRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${range}?valueRenderOption=FORMATTED_VALUE`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!valuesRes.ok) {
    throw await parseGoogleSheetsError(valuesRes);
  }

  const valuesData = (await valuesRes.json()) as { values?: unknown[][] };
  const rows: string[][] = (valuesData.values || []).map((row) =>
    Array.isArray(row) ? row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))) : []
  );

  return {
    spreadsheetTitle: meta.properties?.title || 'Google Sheets',
    tabs,
    activeTabTitle,
    rows,
  };
}

export interface GoogleTokenScopesStatus {
  drive: boolean;
  sheets: boolean;
  forms: boolean;
  docs: boolean;
  slides: boolean;
  missingCount: number;
}

/**
 * Checks which Google Workspace OAuth scopes are currently granted on the active access token.
 */
export async function inspectGoogleTokenScopes(
  accessToken: string
): Promise<GoogleTokenScopesStatus | null> {
  if (!accessToken) return null;
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { scope?: string };
    const scopes = new Set((data.scope || '').split(/\s+/).filter(Boolean));
    const drive = scopes.has('https://www.googleapis.com/auth/drive.file');
    const sheets = scopes.has('https://www.googleapis.com/auth/spreadsheets.readonly');
    const forms =
      scopes.has('https://www.googleapis.com/auth/forms.body.readonly') &&
      scopes.has('https://www.googleapis.com/auth/forms.responses.readonly');
    const docs = scopes.has('https://www.googleapis.com/auth/documents.readonly');
    const slides = scopes.has('https://www.googleapis.com/auth/presentations.readonly');
    const flags = [drive, sheets, forms, docs, slides];
    return {
      drive,
      sheets,
      forms,
      docs,
      slides,
      missingCount: flags.filter((ok) => !ok).length,
    };
  } catch {
    return null;
  }
}
