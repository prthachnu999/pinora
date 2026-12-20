// Supabase Edge Function: fetch-link-preview
// Fetches rich link metadata (title, description, image, author, platform, mediaType)
// across YouTube, Facebook (posts, /share/, Reels, Videos), Instagram, TikTok, X,
// and general websites without browser CORS restrictions.
//
// Deploy:
//   npx supabase functions deploy fetch-link-preview --no-verify-jwt

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface LinkPreviewPayload {
  url: string;
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
  author?: string;
  platform?: string;
  mediaType?: 'link' | 'video' | 'image' | 'file';
  source?: string;
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().trim();
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) {
    return true;
  }
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCodePoint(parseInt(dec, 10));
      } catch {
        return '';
      }
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectPlatform(urlStr: string): string {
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
    return 'web';
  } catch {
    return 'web';
  }
}

function isGenericBlockedTitle(title: string | undefined, platform: string): boolean {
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
      t === 'error' ||
      t === 'watch'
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

function resolveMaybeRelativeUrl(raw: string | undefined, baseUrl: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = decodeHtmlEntities(raw).trim();
  if (!cleaned || cleaned.startsWith('data:')) return undefined;
  try {
    return new URL(cleaned, baseUrl).toString();
  } catch {
    return undefined;
  }
}

function extractMetaFromHtml(html: string, finalUrl: string) {
  const metas = new Map<string, string>();
  const metaTagRegex = /<meta\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaTagRegex.exec(html)) !== null) {
    const tag = match[0];
    const propMatch = tag.match(/\b(?:property|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const contentMatch = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const key = (propMatch?.[1] || propMatch?.[2] || propMatch?.[3] || '').toLowerCase().trim();
    const val = contentMatch?.[1] ?? contentMatch?.[2] ?? contentMatch?.[3] ?? '';
    if (key && val && !metas.has(key)) {
      metas.set(key, decodeHtmlEntities(val));
    }
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const htmlTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]) : undefined;

  const title = metas.get('og:title') || metas.get('twitter:title') || htmlTitle;
  const description =
    metas.get('og:description') || metas.get('twitter:description') || metas.get('description');
  const rawImage =
    metas.get('og:image:secure_url') ||
    metas.get('og:image') ||
    metas.get('twitter:image:src') ||
    metas.get('twitter:image');
  const image = resolveMaybeRelativeUrl(rawImage, finalUrl);
  const siteName = metas.get('og:site_name') || metas.get('application-name');
  const author = metas.get('author') || metas.get('article:author');
  const ogType = (metas.get('og:type') || '').toLowerCase();
  const hasOgVideo = Boolean(metas.get('og:video') || metas.get('og:video:url'));

  return { title, description, image, siteName, author, ogType, hasOgVideo };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 7000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

async function readLimitedText(res: Response, maxBytes = 260_000): Promise<string> {
  if (!res.body) return (await res.text()).slice(0, maxBytes);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      total += value.byteLength;
    }
  } catch {
    // Return partial HTML already read
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

async function tryYouTubePreview(urlStr: string): Promise<LinkPreviewPayload | null> {
  try {
    const res = await fetchWithTimeout(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(urlStr)}&format=json`,
      { headers: { Accept: 'application/json' } },
      5000
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    return {
      url: urlStr,
      title: data.title,
      description: data.author_name ? `ช่อง ${data.author_name} • YouTube` : 'วิดีโอ YouTube',
      image: data.thumbnail_url,
      siteName: 'YouTube',
      author: data.author_name,
      platform: 'youtube',
      mediaType: 'video',
      source: 'edge-youtube-oembed',
    };
  } catch {
    return null;
  }
}

async function tryHtmlOgPreview(urlStr: string, platform: string): Promise<LinkPreviewPayload | null> {
  const userAgents =
    platform === 'facebook' || platform === 'instagram' || platform === 'threads' || platform === 'tiktok'
      ? ['facebookexternalhit/1.1', 'WhatsApp/2.23.20.0']
      : [
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'facebookexternalhit/1.1',
        ];

  let best: LinkPreviewPayload | null = null;

  for (const ua of userAgents) {
    try {
      const res = await fetchWithTimeout(
        urlStr,
        {
          method: 'GET',
          headers: {
            'User-Agent': ua,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'th-TH,th;q=0.9,en-US;q=0.8,en;q=0.7',
          },
        },
        7000
      );

      const finalUrl = res.url || urlStr;
      const finalPlatform = detectPlatform(finalUrl);
      const contentType = (res.headers.get('content-type') || '').toLowerCase();

      if (contentType.startsWith('image/')) {
        try {
          await res.body?.cancel();
        } catch {
          // Ignore
        }
        const fileName = decodeURIComponent(new URL(finalUrl).pathname.split('/').pop() || 'รูปภาพ');
        return {
          url: finalUrl,
          title: fileName,
          image: finalUrl,
          platform: finalPlatform,
          mediaType: 'image',
          source: 'edge-direct-image',
        };
      }
      if (contentType.startsWith('video/')) {
        try {
          await res.body?.cancel();
        } catch {
          // Ignore
        }
        const fileName = decodeURIComponent(new URL(finalUrl).pathname.split('/').pop() || 'วิดีโอ');
        return {
          url: finalUrl,
          title: fileName,
          platform: finalPlatform,
          mediaType: 'video',
          source: 'edge-direct-video',
        };
      }

      if (!res.ok) continue;
      const html = await readLimitedText(res);
      const meta = extractMetaFromHtml(html, finalUrl);

      const isVideoUrl =
        /\/(reel|reels|watch|videos?|shorts|share\/r|share\/v)\b/i.test(finalUrl) ||
        finalPlatform === 'tiktok' ||
        meta.ogType.includes('video') ||
        meta.hasOgVideo;

      const candidate: LinkPreviewPayload = {
        url: finalUrl,
        title: isGenericBlockedTitle(meta.title, finalPlatform) ? undefined : meta.title,
        description: meta.description,
        image: meta.image,
        siteName: meta.siteName,
        author: meta.author,
        platform: finalPlatform,
        mediaType: isVideoUrl ? 'video' : 'link',
        source: 'edge-og',
      };

      if (!candidate.title && candidate.description) {
        candidate.title = candidate.description.slice(0, 96);
      }

      if (candidate.title || candidate.image || candidate.description) {
        best = candidate;
        if (candidate.title && (candidate.image || candidate.description)) {
          return candidate;
        }
      }
    } catch {
      // Try next UA
    }
  }

  return best;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as { url?: string };
    const rawUrl = (body.url || '').trim();
    if (!rawUrl) {
      return new Response(JSON.stringify({ error: 'MISSING_URL' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return new Response(JSON.stringify({ error: 'INVALID_URL' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || isBlockedHostname(parsed.hostname)) {
      return new Response(JSON.stringify({ error: 'UNSUPPORTED_URL' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const normalizedUrl = parsed.toString();
    const platform = detectPlatform(normalizedUrl);

    let result: LinkPreviewPayload | null = null;

    if (platform === 'youtube') {
      result = await tryYouTubePreview(normalizedUrl);
    }

    if (!result || (!result.title && !result.image)) {
      const ogResult = await tryHtmlOgPreview(normalizedUrl, platform);
      if (ogResult) {
        result = {
          ...(result || { url: normalizedUrl, platform }),
          ...ogResult,
          title: result?.title || ogResult.title,
          description: result?.description || ogResult.description,
          image: result?.image || ogResult.image,
        };
      }
    }

    return new Response(
      JSON.stringify(
        result || {
          url: normalizedUrl,
          platform,
          siteName: parsed.hostname.replace(/^www\./, ''),
          mediaType: 'link',
          source: 'edge-fallback',
        }
      ),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'PREVIEW_ERROR' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
