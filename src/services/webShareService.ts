import type { SavedItem } from '../types/pinora';

export type WebShareResult =
  | { status: 'shared'; kind: 'files' | 'text' }
  | { status: 'copied' }
  | { status: 'cancelled' }
  | { status: 'unsupported'; reason: string };

export async function sharePinoraItem(
  item: SavedItem,
  loadFiles?: () => Promise<File[]>
): Promise<WebShareResult> {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const canUseWebShare = Boolean(nav && typeof nav.share === 'function');

  // 1. Try sharing real files via Web Share API Level 2 (mobile / Safari / Edge)
  if (canUseWebShare && loadFiles && typeof nav?.canShare === 'function') {
    try {
      const files = await loadFiles();
      if (files.length > 0 && nav.canShare({ files })) {
        await nav.share({
          title: item.title || 'Pinora',
          text: item.content || item.subtitle || undefined,
          files,
        });
        return { status: 'shared', kind: 'files' };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { status: 'cancelled' };
      }
      // Fall through to link/text sharing
    }
  }

  // 2. Share URL / text via Web Share API
  const shareUrl = item.url && /^https?:\/\//i.test(item.url) ? item.url : undefined;
  const shareText = item.content || item.subtitle || (!shareUrl ? item.title : undefined);

  if (canUseWebShare && (shareUrl || shareText || item.title)) {
    try {
      await nav!.share({
        title: item.title || 'Pinora',
        text: shareText,
        url: shareUrl,
      });
      return { status: 'shared', kind: 'text' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { status: 'cancelled' };
      }
    }
  }

  // 3. Fallback: copy URL or text to clipboard on desktop browsers without Web Share
  const fallbackCopy = shareUrl || item.content || item.title;
  if (fallbackCopy && nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(fallbackCopy);
      return { status: 'copied' };
    } catch {
      // ignore
    }
  }

  return {
    status: 'unsupported',
    reason: 'เบราว์เซอร์นี้ยังไม่รองรับการแชร์โดยตรง (รองรับบนมือถือและเบราว์เซอร์สมัยใหม่)',
  };
}

export async function sharePinoraItemsBulk(
  items: SavedItem[],
  collectionTitle: string,
  loadFiles?: () => Promise<File[]>
): Promise<WebShareResult> {
  if (items.length === 0) {
    return { status: 'unsupported', reason: 'ยังไม่มีรายการสำหรับแชร์' };
  }
  if (items.length === 1) {
    return sharePinoraItem(items[0], loadFiles);
  }

  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const canUseWebShare = Boolean(nav && typeof nav.share === 'function');

  // 1. Try sharing multiple real files via Web Share API Level 2
  if (canUseWebShare && loadFiles && typeof nav?.canShare === 'function') {
    try {
      const files = await loadFiles();
      if (files.length > 0 && nav.canShare({ files })) {
        await nav.share({
          title: collectionTitle || `${files.length} ไฟล์จาก Pinora`,
          files,
        });
        return { status: 'shared', kind: 'files' };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { status: 'cancelled' };
      }
    }
  }

  // 2. Otherwise build a clean summary of titles + links/notes
  const summaryLines = items.map((it, idx) => {
    const url = it.url && /^https?:\/\//i.test(it.url) ? it.url : '';
    const detail = url || (it.content ? it.content.slice(0, 140) : '');
    return detail ? `${idx + 1}. ${it.title}\n${detail}` : `${idx + 1}. ${it.title}`;
  });
  const textPayload = `${collectionTitle} (${items.length} รายการ)\n\n${summaryLines.join('\n\n')}`;

  if (canUseWebShare) {
    try {
      await nav!.share({
        title: collectionTitle || 'Pinora',
        text: textPayload,
      });
      return { status: 'shared', kind: 'text' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { status: 'cancelled' };
      }
    }
  }

  if (nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(textPayload);
      return { status: 'copied' };
    } catch {
      // ignore
    }
  }

  return {
    status: 'unsupported',
    reason: 'เบราว์เซอร์นี้ยังไม่รองรับการแชร์หลายรายการโดยตรง',
  };
}
