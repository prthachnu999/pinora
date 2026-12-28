// Universal Link Preview & Multi-Media Extraction Service for Pinora
// Multi-layer extraction:
//   1. Direct media fast-path (.jpg/.png/.mp4/...)
//   2. Parallel Kirito Media API (/extract + /proxy) + Supabase Edge Function (fetch-link-preview)
//      - Kirito Media API extracts ALL media items (Facebook multi-photo albums & HD/SD MP4,
//        Instagram carousels & Reels MP4, TikTok HD MP4 / slideshows / real captions,
//        X/Twitter multi-photos & videos, YouTube streams, general web images/videos/files)
//      - Supabase Edge Function enriches full post caption (og:description), siteName & author
//   3. Microlink public API fallback
//   4. Smart platform label fallback

import type { ExtractedMediaItem } from '../types/pinora';

export interface LinkPreviewResult {
  url: string;
  finalUrl?: string;
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
  author?: string;
  platform: string;
  mediaType: 'link' | 'video' | 'image' | 'file';
  mediaItems?: ExtractedMediaItem[];
  warning?: string;
  source: string;
}

const DEFAULT_SUPABASE_URL = 'https://tflaujonfxwhplffkpwg.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_QcEcJ-ZA3O3n_W8lYtWdjw_JGliKzWc';
export const KIRITO_MEDIA_API_URL =
  ((import.meta.env.VITE_KIRITO_MEDIA_API_URL as string | undefined) ||
    'https://kirito-media-api.kirito-studio.workers.dev').replace(/\/+$/, '');

const RAILWAY_URL_STORAGE_KEY = 'pinora_railway_media_api_url';

export function getRailwayMediaApiUrl(): string {
  const envUrl = ((import.meta.env.VITE_RAILWAY_MEDIA_API_URL as string | undefined) || '').trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  try {
    const stored = (window.localStorage.getItem(RAILWAY_URL_STORAGE_KEY) || '').trim();
    if (stored) return stored.replace(/\/+$/, '');
  } catch {
    // ignore storage errors
  }
  return '';
}

export interface RailwayMediaFormat {
  quality: string;
  mode: 'mp4' | 'mp3';
  label: string;
  height?: number | null;
  ext: string;
  filesize_mb?: number | null;
}

export interface RailwayMediaInfo {
  title: string;
  thumbnail?: string;
  duration?: number | null;
  duration_string?: string;
  uploader?: string;
  platform: string;
  webpage_url: string;
  description?: string;
  is_audio_only?: boolean;
  recommend_actions?: boolean;
  formats: RailwayMediaFormat[];
}

export interface RailwayDriveDownloadResult {
  filename: string;
  savedTo: string;
  driveFileId: string;
  driveFolderId?: string;
  mimeType: string;
  fileSizeBytes: number;
  uploadMethod?: string;
}

const previewCache = new Map<string, LinkPreviewResult>();

export function buildMediaProxyUrl(
  mediaUrl: string,
  options?: { referer?: string; download?: boolean; filename?: string }
): string {
  if (!mediaUrl || !/^https?:\/\//i.test(mediaUrl)) return mediaUrl;
  if (mediaUrl.startsWith(KIRITO_MEDIA_API_URL)) return mediaUrl;
  const params = new URLSearchParams();
  params.set('url', mediaUrl);
  if (options?.referer) params.set('referer', options.referer);
  if (options?.download) params.set('dl', '1');
  if (options?.filename) params.set('filename', options.filename);
  return `${KIRITO_MEDIA_API_URL}/proxy?${params.toString()}`;
}

export function shouldProxyMediaUrl(mediaUrl: string | undefined): boolean {
  if (!mediaUrl || !/^https?:\/\//i.test(mediaUrl)) return false;
  if (mediaUrl.startsWith(KIRITO_MEDIA_API_URL)) return false;
  try {
    const h = new URL(mediaUrl).hostname.toLowerCase();
    // Never proxy Google Drive thumbnails (require user auth/signed cookie) or YouTube static thumbs
    if (
      h.includes('googleusercontent.com') ||
      h.includes('ytimg.com') ||
      h.includes('supabase.co')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function extractFirstUrl(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/https?:\/\/[^\s<>"']+/i);
  return match ? match[0] : null;
}

const NON_MEDIA_WEBAPP_HOSTS = [
  'docs.google.com',
  'forms.gle',
  'drive.google.com',
  'sheets.google.com',
  'slides.google.com',
  'calendar.google.com',
  'mail.google.com',
  'meet.google.com',
  'script.google.com',
  'colab.research.google.com',
  'notion.so',
  'notion.site',
  'figma.com',
  'canva.com',
  'github.com',
  'gitlab.com',
  'vercel.com',
  'railway.app',
  'supabase.com',
];

export function isNonMediaWebAppUrl(urlStr?: string | null): boolean {
  if (!urlStr || !/^https?:\/\//i.test(urlStr)) return false;
  try {
    const h = new URL(urlStr).hostname.toLowerCase();
    return NON_MEDIA_WEBAPP_HOSTS.some((d) => h === d || h.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

export function getWebAppDisplayInfo(urlStr: string): { siteName: string; subtitle: string } {
  try {
    const parsed = new URL(urlStr);
    const h = parsed.hostname.toLowerCase();
    const p = parsed.pathname.toLowerCase();
    if (h === 'docs.google.com') {
      if (p.startsWith('/forms')) return { siteName: 'Google Forms', subtitle: 'Google Forms' };
      if (p.startsWith('/spreadsheets')) return { siteName: 'Google Sheets', subtitle: 'Google Sheets' };
      if (p.startsWith('/document')) return { siteName: 'Google Docs', subtitle: 'Google Docs' };
      if (p.startsWith('/presentation')) return { siteName: 'Google Slides', subtitle: 'Google Slides' };
      return { siteName: 'Google Docs', subtitle: 'Google Docs' };
    }
    if (h === 'forms.gle') return { siteName: 'Google Forms', subtitle: 'Google Forms' };
    if (h === 'drive.google.com') return { siteName: 'Google Drive', subtitle: 'Google Drive' };
    if (h === 'sheets.google.com') return { siteName: 'Google Sheets', subtitle: 'Google Sheets' };
    if (h === 'slides.google.com') return { siteName: 'Google Slides', subtitle: 'Google Slides' };
    const cleanHost = h.replace(/^www\./, '');
    return { siteName: cleanHost, subtitle: cleanHost };
  } catch {
    return { siteName: 'ลิงก์เว็บ', subtitle: 'ลิงก์เว็บ' };
  }
}

export function getGoogleFormEmbedUrl(urlStr?: string | null): string | null {
  if (!urlStr || !/^https?:\/\//i.test(urlStr)) return null;
  try {
    const parsed = new URL(urlStr);
    if (
      parsed.hostname.toLowerCase() === 'docs.google.com' &&
      /^\/forms\/d\/e\/[^/]+\/viewform\/?$/i.test(parsed.pathname)
    ) {
      parsed.searchParams.set('embedded', 'true');
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function extractGoogleSheetId(urlStr?: string | null): string | null {
  if (!urlStr || !/^https?:\/\//i.test(urlStr)) return null;
  try {
    const parsed = new URL(urlStr);
    if (parsed.hostname.toLowerCase() !== 'docs.google.com') return null;
    const match = parsed.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/i);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

export function extractGoogleFormEditId(urlStr?: string | null): string | null {
  if (!urlStr || !/^https?:\/\//i.test(urlStr)) return null;
  try {
    const parsed = new URL(urlStr);
    if (parsed.hostname.toLowerCase() !== 'docs.google.com') return null;
    const match = parsed.pathname.match(/^\/forms\/d\/([a-zA-Z0-9_-]+)/i);
    if (!match?.[1] || match[1].toLowerCase() === 'e') return null;
    return match[1];
  } catch {
    return null;
  }
}

export function extractGoogleDocId(urlStr?: string | null): string | null {
  if (!urlStr || !/^https?:\/\//i.test(urlStr)) return null;
  try {
    const parsed = new URL(urlStr);
    if (parsed.hostname.toLowerCase() !== 'docs.google.com') return null;
    const match = parsed.pathname.match(/^\/document\/d\/([a-zA-Z0-9_-]+)/i);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

export function extractGoogleSlidesId(urlStr?: string | null): string | null {
  if (!urlStr || !/^https?:\/\//i.test(urlStr)) return null;
  try {
    const parsed = new URL(urlStr);
    if (parsed.hostname.toLowerCase() !== 'docs.google.com') return null;
    const match = parsed.pathname.match(/^\/presentation\/d\/([a-zA-Z0-9_-]+)/i);
    return match?.[1] || null;
  } catch {
    return null;
  }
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
    if (h.includes('soundcloud.com') || h.includes('on.soundcloud.com')) return 'soundcloud';
    if (h.includes('vimeo.com')) return 'vimeo';
    if (h.includes('twitch.tv') || h.includes('clips.twitch.tv')) return 'twitch';
    if (h.includes('bilibili.com') || h.includes('b23.tv')) return 'bilibili';
    if (h.includes('dailymotion.com') || h.includes('dai.ly')) return 'dailymotion';
    if (h.includes('github.com')) return 'github';
    if (h.includes('shopee.')) return 'shopee';
    if (h.includes('lazada.')) return 'lazada';
    if (h.includes('pantip.com')) return 'pantip';
    return 'web';
  } catch {
    return 'web';
  }
}

export function isAudioPlatformUrl(urlStr: string): boolean {
  const p = detectPlatformFromUrl(urlStr);
  return p === 'soundcloud' || /\.(mp3|m4a|wav|flac|ogg|aac)(\?.*)?$/i.test(urlStr);
}

export function isCloudDownloadableMediaUrl(urlStr: string): boolean {
  if (!urlStr || !/^https?:\/\//i.test(urlStr)) return false;
  const p = detectPlatformFromUrl(urlStr);
  if (['youtube', 'tiktok', 'soundcloud', 'vimeo', 'twitch', 'bilibili', 'dailymotion', 'reddit'].includes(p)) {
    return true;
  }
  if (p === 'facebook') {
    return /\/(reel|reels|watch|videos?|share\/r|share\/v)/i.test(urlStr) || /fb\.watch/i.test(urlStr);
  }
  if (p === 'instagram') {
    return /\/(reel|reels|tv|p)\//i.test(urlStr);
  }
  if (p === 'x') {
    return /\/status\/\d+/i.test(urlStr);
  }
  return false;
}

export async function fetchRailwayMediaInfo(urlStr: string): Promise<RailwayMediaInfo | null> {
  const baseUrl = getRailwayMediaApiUrl();
  if (!baseUrl) return null;
  try {
    const res = await fetchJsonWithTimeout(
      `${baseUrl}/info`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlStr }),
      },
      25000
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<RailwayMediaInfo> & { status?: string };
    if (data.status !== 'ok' || !data.title) return null;
    return {
      title: data.title,
      thumbnail: data.thumbnail,
      duration: data.duration,
      duration_string: data.duration_string,
      uploader: data.uploader,
      platform: data.platform || detectPlatformFromUrl(urlStr),
      webpage_url: data.webpage_url || urlStr,
      description: data.description,
      is_audio_only: data.is_audio_only,
      recommend_actions: data.recommend_actions,
      formats: Array.isArray(data.formats) ? data.formats : [],
    };
  } catch {
    return null;
  }
}

export async function downloadUrlToDriveViaRailway(
  urlStr: string,
  options?: {
    folder?: string;
    mode?: 'mp4' | 'mp3' | 'mp4_subs';
    quality?: string;
    driveAccessToken?: string;
    driveFolderId?: string;
  }
): Promise<RailwayDriveDownloadResult> {
  const baseUrl = getRailwayMediaApiUrl();
  if (!baseUrl) {
    throw new Error('RAILWAY_API_NOT_CONFIGURED');
  }
  const mode = options?.mode || (isAudioPlatformUrl(urlStr) ? 'mp3' : 'mp4');
  const res = await fetchJsonWithTimeout(
    `${baseUrl}/download`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: urlStr,
        mode,
        quality: options?.quality || '1080',
        target: 'drive',
        folder: options?.folder || 'gdrive:Pinora Media',
        drive_access_token: options?.driveAccessToken || '',
        drive_folder_id: options?.driveFolderId || '',
      }),
    },
    290000
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Railway download failed (${res.status})`);
  }
  const data = (await res.json()) as {
    status?: string;
    filename?: string;
    saved_to?: string;
    drive_file_id?: string;
    drive_folder_id?: string;
    mime_type?: string;
    file_size_bytes?: number;
    upload_method?: string;
  };
  if (!data.drive_file_id) {
    throw new Error('Railway did not return drive_file_id');
  }
  return {
    filename: data.filename || 'media.mp4',
    savedTo: data.saved_to || options?.folder || 'gdrive:Pinora Media',
    driveFileId: data.drive_file_id,
    driveFolderId: data.drive_folder_id || undefined,
    mimeType: data.mime_type || (mode === 'mp3' ? 'audio/mpeg' : 'video/mp4'),
    fileSizeBytes: Number(data.file_size_bytes || 0),
    uploadMethod: data.upload_method,
  };
}

export async function downloadUrlBlobViaRailway(
  urlStr: string,
  options?: { mode?: 'mp4' | 'mp3'; quality?: string }
): Promise<{ blob: Blob; filename: string; mimeType: string } | null> {
  const baseUrl = getRailwayMediaApiUrl();
  if (!baseUrl) return null;
  try {
    const mode = options?.mode || (isAudioPlatformUrl(urlStr) ? 'mp3' : 'mp4');
    const res = await fetchJsonWithTimeout(
      `${baseUrl}/download`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: urlStr,
          mode,
          quality: options?.quality || '1080',
          target: 'device',
        }),
      },
      290000
    );
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size === 0) return null;
    const headerName = res.headers.get('X-Filename');
    const filename = headerName ? decodeURIComponent(headerName) : mode === 'mp3' ? 'audio.mp3' : 'video.mp4';
    const mimeType = res.headers.get('Content-Type') || blob.type || (mode === 'mp3' ? 'audio/mpeg' : 'video/mp4');
    return { blob, filename, mimeType };
  } catch {
    return null;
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
    case 'twitter':
      return 'X (Twitter)';
    case 'threads':
      return 'Threads';
    case 'reddit':
      return 'Reddit';
    case 'soundcloud':
      return 'SoundCloud';
    case 'vimeo':
      return 'Vimeo';
    case 'twitch':
      return 'Twitch';
    case 'bilibili':
      return 'Bilibili';
    case 'dailymotion':
      return 'Dailymotion';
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
  if (t === 'facebook_media' || t === 'instagram_media' || t === 'tiktok_video') return true;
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
  if (platform === 'tiktok') {
    return (
      t === 'tiktok' ||
      t === 'tiktok - make your day' ||
      t.includes('ดูวิดีโอฉบับเต็มตอนนี้') ||
      t.includes('watch the latest video')
    );
  }
  if (platform === 'x') {
    return t === 'x' || t === 'twitter' || t.includes('javascript is not available');
  }
  return false;
}

function isGenericDescription(desc: string | undefined, platform: string): boolean {
  if (!desc) return true;
  const d = desc.trim().toLowerCase();
  if (!d) return true;
  if (platform === 'tiktok') {
    return (
      d.includes('ดูวิดีโอฉบับเต็มตอนนี้') ||
      d === 'tiktok - make your day' ||
      d.includes('watch the latest video')
    );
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

async function fetchJsonWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 9000): Promise<Response> {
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

interface KiritoExtractResponse {
  ok?: boolean;
  platform?: string;
  title?: string;
  finalUrl?: string;
  warning?: string;
  items?: ExtractedMediaItem[];
}

async function tryKiritoMediaExtract(urlStr: string): Promise<KiritoExtractResponse | null> {
  if (!KIRITO_MEDIA_API_URL) return null;
  try {
    const res = await fetchJsonWithTimeout(
      `${KIRITO_MEDIA_API_URL}/extract`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlStr }),
      },
      12000
    );
    if (!res.ok) return null;
    const data = (await res.json()) as KiritoExtractResponse;
    if (!data?.ok) return null;
    return data;
  } catch {
    return null;
  }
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
      8000
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<LinkPreviewResult> & { error?: string };
    if (data.error) return null;
    const platform = data.platform || detectPlatformFromUrl(data.url || urlStr);
    const cleanTitle = isGenericTitle(data.title, platform) ? undefined : data.title?.trim();
    const cleanDesc = isGenericDescription(data.description, platform)
      ? undefined
      : data.description?.trim();
    if (!cleanTitle && !data.image && !cleanDesc) return null;
    return {
      url: data.url || urlStr,
      title: cleanTitle,
      description: cleanDesc,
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
      platform === 'youtube';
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

function normalizeExtractedItems(rawItems: ExtractedMediaItem[] | undefined): ExtractedMediaItem[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return [];
  const seen = new Set<string>();
  const cleaned: ExtractedMediaItem[] = [];
  for (const item of rawItems) {
    if (!item?.url || !/^https?:\/\//i.test(item.url)) continue;
    const kind = item.kind || 'image';
    const key = `${kind}|${item.url.split('?')[0]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push({
      url: item.url,
      kind,
      ext: item.ext,
      thumb: item.thumb,
      title: item.title,
    });
    if (cleaned.length >= 30) break;
  }
  return cleaned;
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

  // Skip scraping interactive web apps (Google Forms/Sheets/Docs/Drive, Notion, Figma, etc.)
  // so we never pull UI icons/flags/screenshots as fake mediaItems or auto-archive them.
  if (isNonMediaWebAppUrl(urlStr)) {
    const info = getWebAppDisplayInfo(urlStr);
    const cleanResult: LinkPreviewResult = {
      url: urlStr,
      title: info.siteName,
      description: info.subtitle,
      siteName: info.siteName,
      platform,
      mediaType: 'link',
      mediaItems: undefined,
      image: undefined,
      source: 'webapp-clean',
    };
    previewCache.set(urlStr, cleanResult);
    return cleanResult;
  }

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
      mediaItems: [{ url: urlStr, kind: 'image', title: fileName }],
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
      mediaItems: [{ url: urlStr, kind: 'video', ext: 'mp4', title: fileName }],
      source: 'direct-video',
    };
    previewCache.set(urlStr, directVid);
    return directVid;
  }

  // Layer 1: Instant YouTube oEmbed (fast & reliable, no need to wait for proxy)
  if (platform === 'youtube') {
    const yt = await tryClientYouTubeOembed(urlStr);
    if (yt && yt.title && yt.source === 'youtube-oembed') {
      previewCache.set(urlStr, yt);
      return yt;
    }
  }

  // Layer 2: Run Kirito Media API (multi-media extractor) + Supabase Edge Function (OG caption) in PARALLEL!
  const [kiritoRes, edgeRes] = await Promise.all([
    tryKiritoMediaExtract(urlStr),
    trySupabaseEdgePreview(urlStr),
  ]);

  const extractedItems = normalizeExtractedItems(kiritoRes?.items);
  const resolvedPlatform =
    (kiritoRes?.platform === 'twitter' ? 'x' : kiritoRes?.platform) ||
    edgeRes?.platform ||
    platform;
  const resolvedFinalUrl = kiritoRes?.finalUrl || edgeRes?.url || urlStr;

  const kiritoTitleClean = isGenericTitle(kiritoRes?.title, resolvedPlatform)
    ? undefined
    : kiritoRes?.title?.trim();
  const edgeTitleClean = isGenericTitle(edgeRes?.title, resolvedPlatform)
    ? undefined
    : edgeRes?.title?.trim();
  const edgeDescClean = isGenericDescription(edgeRes?.description, resolvedPlatform)
    ? undefined
    : edgeRes?.description?.trim();

  // For TikTok & X, Kirito Media API gets the real caption/tweet text (Edge often gets generic SEO)
  const mergedTitle =
    resolvedPlatform === 'tiktok' || resolvedPlatform === 'x'
      ? kiritoTitleClean || edgeTitleClean || getSmartFallbackTitle(resolvedFinalUrl, resolvedPlatform)
      : edgeTitleClean || kiritoTitleClean || getSmartFallbackTitle(resolvedFinalUrl, resolvedPlatform);

  const mergedDescription =
    edgeDescClean ||
    (kiritoTitleClean && kiritoTitleClean !== mergedTitle ? kiritoTitleClean : undefined) ||
    (resolvedPlatform === 'tiktok' && kiritoTitleClean ? kiritoTitleClean : undefined);

  // Pick best cover image: prefer first extracted image or video thumbnail, fallback to Edge OG image
  const firstVideo = extractedItems.find((i) => i.kind === 'video');
  const firstImage = extractedItems.find((i) => i.kind === 'image');
  const mergedImage =
    firstVideo?.thumb ||
    firstImage?.url ||
    edgeRes?.image ||
    undefined;

  // Accurate mediaType classification (NEVER misclassify Facebook /share/p/ photo posts as video!)
  let mergedMediaType: 'link' | 'video' | 'image' | 'file' = 'link';
  if (resolvedPlatform === 'youtube') {
    mergedMediaType = 'video';
  } else if (firstVideo) {
    mergedMediaType = 'video';
  } else if (extractedItems.length === 1 && extractedItems[0].kind === 'file') {
    mergedMediaType = 'file';
  } else {
    mergedMediaType = 'link';
  }

  if (extractedItems.length > 0 || edgeRes || kiritoTitleClean) {
    // If Edge returned an image that isn't in extractedItems yet, keep it as cover (and add as fallback media if 0 items)
    const finalMediaItems =
      extractedItems.length > 0
        ? extractedItems
        : mergedImage
        ? [{ url: mergedImage, kind: 'image' as const, title: mergedTitle }]
        : undefined;

    const merged: LinkPreviewResult = {
      url: urlStr,
      finalUrl: resolvedFinalUrl,
      title: mergedTitle,
      description: mergedDescription,
      image: mergedImage,
      siteName: edgeRes?.siteName || getPlatformDisplayName(resolvedPlatform, resolvedFinalUrl),
      author: edgeRes?.author,
      platform: resolvedPlatform,
      mediaType: mergedMediaType,
      mediaItems: finalMediaItems,
      warning: kiritoRes?.warning,
      source:
        extractedItems.length > 0 && edgeRes
          ? 'kirito+edge'
          : extractedItems.length > 0
          ? 'kirito-media-api'
          : edgeRes?.source || 'supabase-edge',
    };
    previewCache.set(urlStr, merged);
    return merged;
  }

  // Layer 2.5: Railway Cloud Media Downloader (/info) fallback for SoundCloud, Reddit, Vimeo, Twitch, or blocked social clips
  if (isCloudDownloadableMediaUrl(urlStr) && getRailwayMediaApiUrl()) {
    const rwInfo = await fetchRailwayMediaInfo(urlStr);
    if (rwInfo) {
      const rwPreview: LinkPreviewResult = {
        url: urlStr,
        finalUrl: rwInfo.webpage_url || urlStr,
        title: rwInfo.title,
        description: rwInfo.description || rwInfo.uploader || getPlatformDisplayName(platform, urlStr),
        image: rwInfo.thumbnail || undefined,
        siteName: getPlatformDisplayName(platform, urlStr),
        author: rwInfo.uploader || undefined,
        platform,
        mediaType: rwInfo.is_audio_only ? 'file' : 'video',
        source: 'railway-cloud-api',
      };
      previewCache.set(urlStr, rwPreview);
      return rwPreview;
    }
  }

  // Layer 3: Microlink public API fallback
  const microRes = await tryMicrolinkPreview(urlStr);
  if (microRes && (microRes.title || microRes.image || microRes.description)) {
    const finalized: LinkPreviewResult = {
      ...microRes,
      title: microRes.title || getSmartFallbackTitle(microRes.url || urlStr, microRes.platform),
      mediaItems: microRes.image
        ? [{ url: microRes.image, kind: 'image', title: microRes.title }]
        : undefined,
    };
    previewCache.set(urlStr, finalized);
    return finalized;
  }

  // Layer 4: Smart platform fallback
  const isVideoUrl =
    /\/(reel|reels|watch|videos?|shorts|share\/r|share\/v)\b/i.test(urlStr) ||
    platform === 'youtube';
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
