// Universal Link Preview Service for Pinora
// Multi-layer extraction:
//   1. Instant direct media / YouTube oEmbed
//   2. Supabase Edge Function (fetch-link-preview) — resolves Facebook /share/, Reels, Videos,
//      Instagram, TikTok, X/Twitter, and general web OG metadata without CORS limits
//   3. Microlink public API fallback (works immediately even before Edge Function deploy)
//   4. Smart platform label fallback (never leaves ugly raw URLs)

export interface LinkPreviewResult {
  url: string;
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
  author?: string;
  platform: string;
  mediaType: 'link' | 'video' | 'image' | 'file';
  source: string;
}

const DEFAULT_SUPABASE_URL = 'https://tflaujonfxwhplffkpwg.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_QcEcJ-ZA3O3n_W8lYtWdjw_JGliKzWc';

const previewCache = new Map<string, LinkPreviewResult>();

export function extractFirstUrl(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/https?:\/\/[^\s<>"']+/i);
  return match ? match[0] : null;
}

export function detectPlatformFromUrl(urlStr: string): string {
  try {
    const h = new URL(urlStr).hostname.toLowerCase();
    if (h.includes('youtube.com') || h.includes('youtu.be')) return 'youtube';
    if (h.includes('facebook.com') || h.includes('fb.watch') || h.includes('fb.com')) return 'facebook';
    if (h.includes('instagram.com') || h.includes('instagr.am')) return 'instagram';
    if (h.includes('tiktok.com')) return 'tiktok';
    if (h === 'x.com' || h.endsWith('.x.com') || h.includes('twitter.com')) return 'x';
    if (h.includes('threads.net') || h.includes('threads.com')) return 'threads';
    if (h.includes('reddit.com') || h.includes('redd.it')) return 'reddit';
    if (h.includes('github.com')) return 'github';
    if (h.includes('shopee.')) return 'shopee';
    if (h.includes('lazada.')) return 'lazada';
    if (h.includes('pantip.com')) return 'pantip';
    return 'web';
  } catch {
    return 'web';
  }
}

export function getPlatformDisplayName(platform: string, urlStr?: string): string {
  switch (platform) {
    case 'youtube':
      return 'YouTube';
    case 'facebook':
      return 'Facebook';
    case 'instagram':
      return 'Instagram';
    case 'tiktok':
      return 'TikTok';
    case 'x':
      return 'X (Twitter)';
    case 'threads':
      return 'Threads';
    case 'reddit':
      return 'Reddit';
    case 'github':
      return 'GitHub';
    case 'shopee':
      return 'Shopee';
    case 'lazada':
      return 'Lazada';
    case 'pantip':
      return 'Pantip';
    default:
      try {
        return urlStr ? new URL(urlStr).hostname.replace(/^www\./, '') : 'เว็บไซต์';
      } catch {
        return 'เว็บไซต์';
      }
  }
}

function getSmartFallbackTitle(urlStr: string, platform: string): string {
  try {
    const parsed = new URL(urlStr);
    const p = parsed.pathname.toLowerCase();
    if (platform === 'facebook') {
      if (p.includes('/share/r/') || p.includes('/reel')) return 'Reels จาก Facebook';
      if (p.includes('/share/v/') || p.includes('/watch') || p.includes('/video')) return 'วิดีโอจาก Facebook';
      if (p.includes('/groups/')) return 'โพสต์กลุ่ม Facebook';
      return 'โพสต์จาก Facebook';
    }
    if (platform === 'instagram') {
      if (p.includes('/reel')) return 'Reels จาก Instagram';
      if (p.includes('/stories')) return 'สตอรี่จาก Instagram';
      return 'โพสต์จาก Instagram';
    }
    if (platform === 'tiktok') {
      return p.includes('/photo/') ? 'รูปภาพจาก TikTok' : 'วิดีโอจาก TikTok';
    }
    if (platform === 'x') return 'โพสต์จาก X';
    if (platform === 'threads') return 'โพสต์จาก Threads';
    if (platform === 'youtube') {
      return p.includes('/shorts/') ? 'YouTube Shorts' : 'วิดีโอ YouTube';
    }
    const host = parsed.hostname.replace(/^www\./, '');
    const lastSeg = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || '');
    return lastSeg && lastSeg.length > 2 && lastSeg.length <= 60 ? `${lastSeg} • ${host}` : host;
  } catch {
    return urlStr.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48);
  }
}

function isGenericTitle(title: string | undefined, platform: string): boolean {
  if (!title) return true;
  const t = title.trim().toLowerCase();
  if (!t || t.length < 2) return true;
  if (platform === 'facebook') {
    return (
      t === 'facebook' ||
      t === 'log into facebook' ||
      t === 'log in or sign up' ||
      t === 'เข้าสู่ระบบ facebook' ||
      t === 'เข้าสู่ระบบหรือสมัครใช้งาน' ||
      t === 'error'
    );
  }
  if (platform === 'instagram') {
    return t === 'instagram' || t === 'login • instagram';
  }
  if (platform === 'x') {
    return t === 'x' || t === 'twitter' || t.includes('javascript is not available');
  }
  return false;
}

function getYouTubeId(urlStr: string): string | null {
  try {
    const u = new URL(urlStr);
    if (u.hostname.includes('youtu.be')) {
      return u.pathname.replace('/', '').split('/')[0] || null;
    }
    if (u.pathname.startsWith('/shorts/')) {
      return u.pathname.split('/')[2] || null;
    }
    if (u.pathname.startsWith('/live/')) {
      return u.pathname.split('/')[2] || null;
    }
    return u.searchParams.get('v');
  } catch {
    return null;
  }
}

async function fetchJsonWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 6500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function tryClientYouTubeOembed(urlStr: string): Promise<LinkPreviewResult | null> {
  const ytId = getYouTubeId(urlStr);
  const fallbackThumb = ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : undefined;
  try {
    const res = await fetchJsonWithTimeout(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(urlStr)}&format=json`,
      { headers: { Accept: 'application/json' } },
      4500
    );
    if (res.ok) {
      const data = (await res.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      return {
        url: urlStr,
        title: data.title || 'วิดีโอ YouTube',
        description: data.author_name ? `ช่อง ${data.author_name} • YouTube` : 'วิดีโอ YouTube',
        image: data.thumbnail_url || fallbackThumb,
        siteName: 'YouTube',
        author: data.author_name,
        platform: 'youtube',
        mediaType: 'video',
        source: 'youtube-oembed',
      };
    }
  } catch {
    // Fall through
  }
  if (fallbackThumb) {
    return {
      url: urlStr,
      title: getSmartFallbackTitle(urlStr, 'youtube'),
      description: 'วิดีโอ YouTube',
      image: fallbackThumb,
      siteName: 'YouTube',
      platform: 'youtube',
      mediaType: 'video',
      source: 'youtube-thumb',
    };
  }
  return null;
}

async function trySupabaseEdgePreview(urlStr: string): Promise<LinkPreviewResult | null> {
  const supabaseUrl =
    (import.meta.env.VITE_SUPABASE_URL as string | undefined) || DEFAULT_SUPABASE_URL;
  const supabaseKey =
    (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
    DEFAULT_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !supabaseKey) return null;

  try {
    const res = await fetchJsonWithTimeout(
      `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/fetch-link-preview`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
        },
        body: JSON.stringify({ url: urlStr }),
      },
      7500
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<LinkPreviewResult> & { error?: string };
    if (data.error) return null;
    const platform = data.platform || detectPlatformFromUrl(data.url || urlStr);
    const cleanTitle = isGenericTitle(data.title, platform) ? undefined : data.title?.trim();
    if (!cleanTitle && !data.image && !data.description) return null;
    return {
      url: data.url || urlStr,
      title: cleanTitle,
      description: data.description?.trim(),
      image: data.image,
      siteName: data.siteName || getPlatformDisplayName(platform, data.url || urlStr),
      author: data.author,
      platform,
      mediaType: data.mediaType || 'link',
      source: data.source || 'supabase-edge',
    };
  } catch {
    return null;
  }
}

async function tryMicrolinkPreview(urlStr: string): Promise<LinkPreviewResult | null> {
  try {
    const res = await fetchJsonWithTimeout(
      `https://api.microlink.io/?url=${encodeURIComponent(urlStr)}`,
      { headers: { Accept: 'application/json' } },
      6500
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      status?: string;
      data?: {
        url?: string;
        title?: string;
        description?: string;
        author?: string;
        publisher?: string;
        image?: { url?: string };
        logo?: { url?: string };
        video?: { url?: string };
      };
    };
    if (json.status !== 'success' || !json.data) return null;
    const d = json.data;
    const resolvedUrl = d.url || urlStr;
    const platform = detectPlatformFromUrl(resolvedUrl);
    const cleanTitle = isGenericTitle(d.title, platform) ? undefined : d.title?.trim();
    const isVideo =
      Boolean(d.video?.url) ||
      /\/(reel|reels|watch|videos?|shorts|share\/r|share\/v)\b/i.test(resolvedUrl) ||
      platform === 'youtube' ||
      platform === 'tiktok';
    if (!cleanTitle && !d.image?.url && !d.description) return null;
    return {
      url: resolvedUrl,
      title: cleanTitle,
      description: d.description?.trim(),
      image: d.image?.url || undefined,
      siteName: d.publisher || getPlatformDisplayName(platform, resolvedUrl),
      author: d.author || undefined,
      platform,
      mediaType: isVideo ? 'video' : 'link',
      source: 'microlink',
    };
  } catch {
    return null;
  }
}

export async function fetchLinkPreview(
  rawUrl: string,
  options?: { forceRefresh?: boolean }
): Promise<LinkPreviewResult> {
  const urlStr = rawUrl.trim();
  if (!options?.forceRefresh && previewCache.has(urlStr)) {
    return previewCache.get(urlStr)!;
  }

  const platform = detectPlatformFromUrl(urlStr);

  // Direct image/video URL fast path
  if (/\.(png|jpe?g|gif|webp|avif|svg)(\?.*)?$/i.test(urlStr)) {
    const fileName = decodeURIComponent(urlStr.split('?')[0].split('/').pop() || 'รูปภาพ');
    const directImg: LinkPreviewResult = {
      url: urlStr,
      title: fileName,
      description: getPlatformDisplayName(platform, urlStr),
      image: urlStr,
      siteName: getPlatformDisplayName(platform, urlStr),
      platform,
      mediaType: 'image',
      source: 'direct-image',
    };
    previewCache.set(urlStr, directImg);
    return directImg;
  }
  if (/\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(urlStr)) {
    const fileName = decodeURIComponent(urlStr.split('?')[0].split('/').pop() || 'วิดีโอ');
    const directVid: LinkPreviewResult = {
      url: urlStr,
      title: fileName,
      description: getPlatformDisplayName(platform, urlStr),
      siteName: getPlatformDisplayName(platform, urlStr),
      platform,
      mediaType: 'video',
      source: 'direct-video',
    };
    previewCache.set(urlStr, directVid);
    return directVid;
  }

  // Layer 1: Instant YouTube oEmbed
  if (platform === 'youtube') {
    const yt = await tryClientYouTubeOembed(urlStr);
    if (yt && yt.title && yt.source === 'youtube-oembed') {
      previewCache.set(urlStr, yt);
      return yt;
    }
  }

  // Layer 2: Supabase Edge Function (best for Facebook, Instagram, TikTok, X, and CORS-blocked sites)
  const edgeRes = await trySupabaseEdgePreview(urlStr);
  if (edgeRes && (edgeRes.title || edgeRes.image)) {
    const finalized: LinkPreviewResult = {
      ...edgeRes,
      title: edgeRes.title || getSmartFallbackTitle(edgeRes.url || urlStr, edgeRes.platform),
    };
    previewCache.set(urlStr, finalized);
    return finalized;
  }

  // Layer 3: Microlink public API fallback (works immediately without Edge Function deployment)
  const microRes = await tryMicrolinkPreview(urlStr);
  if (microRes && (microRes.title || microRes.image || microRes.description)) {
    const finalized: LinkPreviewResult = {
      ...microRes,
      title: microRes.title || getSmartFallbackTitle(microRes.url || urlStr, microRes.platform),
    };
    previewCache.set(urlStr, finalized);
    return finalized;
  }

  // Layer 4: Smart platform fallback
  const isVideoUrl =
    /\/(reel|reels|watch|videos?|shorts|share\/r|share\/v)\b/i.test(urlStr) ||
    platform === 'youtube' ||
    platform === 'tiktok';
  const fallback: LinkPreviewResult = {
    url: urlStr,
    title: getSmartFallbackTitle(urlStr, platform),
    description: `${getPlatformDisplayName(platform, urlStr)} • ${urlStr.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)}`,
    siteName: getPlatformDisplayName(platform, urlStr),
    platform,
    mediaType: isVideoUrl ? 'video' : 'link',
    source: 'fallback',
  };
  previewCache.set(urlStr, fallback);
  return fallback;
}
