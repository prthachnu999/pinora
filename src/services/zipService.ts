import type { ExtractedMediaItem, SavedItem } from '../types/pinora';
import { resolvePlayableMediaUrl, resolveSlideMediaBlob } from './mediaService';
import { buildMediaProxyUrl, shouldProxyMediaUrl } from './linkPreviewService';

// Standard IEEE 802.3 CRC-32 lookup table (for valid ZIP archives)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'untitled';
}

function inferExtension(item: SavedItem, mimeType?: string): string {
  if (item.fileName && /\.[a-z0-9]{1,8}$/i.test(item.fileName)) {
    return item.fileName.slice(item.fileName.lastIndexOf('.'));
  }
  const mime = (mimeType || item.mimeType || '').toLowerCase();
  if (mime.includes('png')) return '.png';
  if (mime.includes('jpeg') || mime.includes('jpg')) return '.jpg';
  if (mime.includes('webp')) return '.webp';
  if (mime.includes('gif')) return '.gif';
  if (mime.includes('mp4')) return '.mp4';
  if (mime.includes('webm')) return '.webm';
  if (mime.includes('quicktime') || mime.includes('mov')) return '.mov';
  if (mime.includes('mpeg') || mime.includes('mp3')) return '.mp3';
  if (mime.includes('pdf')) return '.pdf';
  if (mime.includes('plain') || item.type === 'note' || item.type === 'link') return '.txt';
  if (item.type === 'image') return '.png';
  if (item.type === 'video') return '.mp4';
  if (item.type === 'audio') return '.mp3';
  return '';
}

function inferMediaItemExtension(media: ExtractedMediaItem, mimeType?: string): string {
  if (media.ext && /^[a-z0-9]{2,5}$/i.test(media.ext)) {
    return `.${media.ext.toLowerCase()}`;
  }
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('png')) return '.png';
  if (mime.includes('webp')) return '.webp';
  if (mime.includes('gif')) return '.gif';
  if (mime.includes('jpeg') || mime.includes('jpg')) return '.jpg';
  if (mime.includes('mp4')) return media.kind === 'audio' ? '.m4a' : '.mp4';
  if (mime.includes('webm')) return '.webm';
  if (mime.includes('mpeg')) return '.mp3';
  if (mime.includes('pdf')) return '.pdf';
  if (media.kind === 'video') return '.mp4';
  if (media.kind === 'audio') return '.mp3';
  if (media.kind === 'image') return '.jpg';
  return '.bin';
}

function buildUniqueFileName(rawBase: string, ext: string, usedNames: Set<string>): string {
  const safeBase = sanitizeFileName(rawBase);
  const hasExt = ext && safeBase.toLowerCase().endsWith(ext.toLowerCase());
  const baseNoExt = hasExt ? safeBase.slice(0, -ext.length) : safeBase;
  let candidate = `${baseNoExt}${ext}`;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${baseNoExt} (${counter})${ext}`;
    counter += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function toDosTimeDate(date: Date): { time: number; dateVal: number } {
  const seconds = Math.floor(date.getSeconds() / 2);
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | seconds;
  const year = Math.max(1980, date.getFullYear()) - 1980;
  const dateVal = (year << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, dateVal };
}

/**
 * Zero-dependency Store-mode (method 0) ZIP archive builder with UTF-8 flag (0x0800)
 * so Thai filenames extract cleanly on Windows, macOS, Android, and iOS.
 */
export function buildZipBlob(entries: { name: string; bytes: Uint8Array }[]): Blob {
  const encoder = new TextEncoder();
  const now = new Date();
  const { time, dateVal } = toDosTimeDate(now);

  const localParts: BlobPart[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.bytes;
    const checksum = crc32(data);
    const size = data.byteLength;

    // Local File Header (30 bytes + filename)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, 0x04034b50, true); // signature
    lfhView.setUint16(4, 20, true); // version needed
    lfhView.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lfhView.setUint16(8, 0, true); // compression method: Store (0)
    lfhView.setUint16(10, time, true);
    lfhView.setUint16(12, dateVal, true);
    lfhView.setUint32(14, checksum, true);
    lfhView.setUint32(18, size, true);
    lfhView.setUint32(22, size, true);
    lfhView.setUint16(26, nameBytes.length, true);
    lfhView.setUint16(28, 0, true); // extra field length
    lfh.set(nameBytes, 30);

    localParts.push(lfh, data as unknown as BlobPart);

    // Central Directory Header (46 bytes + filename)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cdhView = new DataView(cdh.buffer);
    cdhView.setUint32(0, 0x02014b50, true); // signature
    cdhView.setUint16(4, 20, true); // version made by
    cdhView.setUint16(6, 20, true); // version needed
    cdhView.setUint16(8, 0x0800, true); // UTF-8 filename flag
    cdhView.setUint16(10, 0, true); // compression method: Store (0)
    cdhView.setUint16(12, time, true);
    cdhView.setUint16(14, dateVal, true);
    cdhView.setUint32(16, checksum, true);
    cdhView.setUint32(20, size, true);
    cdhView.setUint32(24, size, true);
    cdhView.setUint16(28, nameBytes.length, true);
    cdhView.setUint16(30, 0, true); // extra length
    cdhView.setUint16(32, 0, true); // comment length
    cdhView.setUint16(34, 0, true); // disk number start
    cdhView.setUint16(36, 0, true); // internal attrs
    cdhView.setUint32(38, 0, true); // external attrs
    cdhView.setUint32(42, offset, true); // local header offset
    cdh.set(nameBytes, 46);
    centralParts.push(cdh);

    offset += lfh.byteLength + size;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.byteLength;

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);
  eocdView.setUint16(20, 0, true);

  return new Blob(
    [...localParts, ...(centralParts as unknown as BlobPart[]), eocd as unknown as BlobPart],
    { type: 'application/zip' }
  );
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function fetchExtractedMediaBlob(
  media: ExtractedMediaItem,
  referer?: string
): Promise<{ blob: Blob; mimeType?: string } | null> {
  const fetchUrl = shouldProxyMediaUrl(media.url)
    ? buildMediaProxyUrl(media.url, { referer })
    : media.url;
  try {
    const res = await fetch(fetchUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size === 0) return null;
    return { blob, mimeType: blob.type };
  } catch {
    return null;
  }
}

async function resolveItemToBlobs(
  item: SavedItem,
  userId?: string | null
): Promise<{ blob: Blob; baseName: string; ext: string }[]> {
  const isHostedFile = Boolean(item.driveFileId || item.localMediaId || item.storagePath);

  // Extracted multi-media or social post media (Facebook albums, IG carousels, TikTok HD MP4, X photos, etc.)
  if (!isHostedFile && item.mediaItems && item.mediaItems.length > 0) {
    const results: { blob: Blob; baseName: string; ext: string }[] = [];
    const referer = item.mediaReferer || item.url;
    for (let i = 0; i < item.mediaItems.length; i++) {
      const m = item.mediaItems[i];
      let blob: Blob | null = null;
      let mimeType: string | undefined = m.mimeType;

      // 1. Prefer archived Drive / local IndexedDB copy first (instant, never expires)
      if (m.driveFileId || m.localMediaId) {
        blob = await resolveSlideMediaBlob(m, userId);
        if (blob) mimeType = blob.type || mimeType;
      }

      // 2. Fallback to external proxy/direct URL
      if (!blob) {
        const fetched = await fetchExtractedMediaBlob(m, referer);
        if (fetched) {
          blob = fetched.blob;
          mimeType = fetched.mimeType || mimeType;
        }
      }

      if (!blob) continue;
      const ext = inferMediaItemExtension(m, mimeType);
      const baseName =
        item.mediaItems.length > 1
          ? `${item.title.slice(0, 56)}_${String(i + 1).padStart(2, '0')}`
          : item.title.slice(0, 64);
      results.push({ blob, baseName, ext });
    }
    if (results.length > 0) return results;
  }

  if (item.type === 'note') {
    const lines = [
      item.title,
      '='.repeat(Math.min(40, Math.max(8, item.title.length))),
      '',
      item.content || item.subtitle || '',
      item.tags && item.tags.length > 0 ? `\nแท็ก: ${item.tags.map((t) => `#${t}`).join(' ')}` : '',
    ];
    return [
      {
        blob: new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }),
        baseName: item.fileName || item.title,
        ext: '.txt',
      },
    ];
  }

  if (item.type === 'link') {
    const text = `${item.title}\n${item.url || ''}\n${item.subtitle ? `\n${item.subtitle}\n` : ''}`;
    return [
      {
        blob: new Blob([text], { type: 'text/plain;charset=utf-8' }),
        baseName: item.fileName || item.title,
        ext: '.txt',
      },
    ];
  }

  const resolved = await resolvePlayableMediaUrl(item, userId);
  if (!resolved.url) return [];

  try {
    const res = await fetch(resolved.url);
    if (!res.ok) return [];
    const blob = await res.blob();
    return [
      {
        blob,
        baseName: item.fileName || item.title,
        ext: inferExtension(item, blob.type || item.mimeType),
      },
    ];
  } catch {
    return [];
  } finally {
    resolved.revoke?.();
  }
}

export async function downloadItemsBundle(
  items: SavedItem[],
  bundleName: string,
  userId?: string | null,
  onProgress?: (current: number, total: number, label: string) => void
): Promise<{ downloaded: number; failed: number; asZip: boolean }> {
  if (items.length === 0) return { downloaded: 0, failed: 0, asZip: false };

  // Single item: direct download if 1 file, or clean .zip if it's a multi-media album
  if (items.length === 1) {
    const item = items[0];
    onProgress?.(1, 1, item.title);
    const files = await resolveItemToBlobs(item, userId);
    if (files.length === 0) return { downloaded: 0, failed: 1, asZip: false };
    if (files.length === 1) {
      const f = files[0];
      const fileName = buildUniqueFileName(f.baseName, f.ext, new Set());
      triggerBrowserDownload(f.blob, fileName);
      return { downloaded: 1, failed: 0, asZip: false };
    }
    const usedNames = new Set<string>();
    const entries: { name: string; bytes: Uint8Array }[] = [];
    for (const f of files) {
      const buffer = await f.blob.arrayBuffer();
      const fileName = buildUniqueFileName(f.baseName, f.ext, usedNames);
      entries.push({ name: fileName, bytes: new Uint8Array(buffer) });
    }
    const zipBlob = buildZipBlob(entries);
    triggerBrowserDownload(zipBlob, `${sanitizeFileName(item.title)}.zip`);
    return { downloaded: entries.length, failed: 0, asZip: true };
  }

  // Multiple items: pack into a clean UTF-8 .zip archive
  const entries: { name: string; bytes: Uint8Array }[] = [];
  const usedNames = new Set<string>();
  let failed = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    onProgress?.(i + 1, items.length, item.title);
    const files = await resolveItemToBlobs(item, userId);
    if (files.length === 0) {
      failed += 1;
      continue;
    }
    for (const f of files) {
      const buffer = await f.blob.arrayBuffer();
      const fileName = buildUniqueFileName(f.baseName, f.ext, usedNames);
      entries.push({ name: fileName, bytes: new Uint8Array(buffer) });
    }
  }

  if (entries.length === 0) {
    return { downloaded: 0, failed, asZip: true };
  }

  const zipBlob = buildZipBlob(entries);
  const safeZipName = `${sanitizeFileName(bundleName)}.zip`;
  triggerBrowserDownload(zipBlob, safeZipName);
  return { downloaded: entries.length, failed, asZip: true };
}

export async function extractFilesFromItems(
  items: SavedItem[],
  userId?: string | null,
  onProgress?: (current: number, total: number, label: string) => void
): Promise<{ files: File[]; failed: number }> {
  const result: File[] = [];
  const usedNames = new Set<string>();
  let failed = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    onProgress?.(i + 1, items.length, item.title);
    const blobs = await resolveItemToBlobs(item, userId);
    if (blobs.length === 0) {
      failed += 1;
      continue;
    }
    for (const f of blobs) {
      const fileName = buildUniqueFileName(f.baseName, f.ext, usedNames);
      result.push(
        new File([f.blob], fileName, {
          type: f.blob.type || item.mimeType || 'application/octet-stream',
          lastModified: Date.now(),
        })
      );
    }
  }

  return { files: result, failed };
}
