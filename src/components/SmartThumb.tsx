import React, { useEffect, useMemo, useState } from 'react';
import { buildMediaProxyUrl, shouldProxyMediaUrl } from '../services/linkPreviewService';

interface SmartThumbProps {
  src?: string;
  fallbackSrcs?: string[];
  referer?: string;
  alt?: string;
  className?: string;
  fallback?: React.ReactNode;
}

/**
 * Resilient thumbnail image with automatic Kirito Media API proxy retry and multi-source fallback.
 * Never displays broken browser image icons (e.g. when Google Drive thumbnailLink expires or social CDNs block hotlinking).
 */
export function SmartThumb({
  src,
  fallbackSrcs,
  referer,
  alt = '',
  className = '',
  fallback = null,
}: SmartThumbProps) {
  const candidates = useMemo(() => {
    const rawList = [src, ...(fallbackSrcs || [])].filter(
      (u): u is string => Boolean(u && u.trim())
    );
    const expanded: string[] = [];
    const seen = new Set<string>();
    for (const u of rawList) {
      if (!seen.has(u)) {
        seen.add(u);
        expanded.push(u);
      }
      if (shouldProxyMediaUrl(u)) {
        const proxied = buildMediaProxyUrl(u, { referer });
        if (!seen.has(proxied)) {
          seen.add(proxied);
          expanded.push(proxied);
        }
      }
    }
    return expanded;
  }, [src, fallbackSrcs, referer]);

  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
  }, [candidates]);

  const activeSrc = candidates[idx];
  if (!activeSrc) {
    return <>{fallback}</>;
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      loading="lazy"
      onError={() => setIdx((prev) => prev + 1)}
      className={className}
    />
  );
}
