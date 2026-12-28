import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildMediaProxyUrl, shouldProxyMediaUrl } from '../services/linkPreviewService';
import {
  cacheDriveThumbnailFromUrl,
  getCachedDriveThumbnailBlob,
  resolveFreshDriveThumbnail,
} from '../services/mediaService';

interface SmartThumbProps {
  src?: string;
  fallbackSrcs?: string[];
  referer?: string;
  driveFileId?: string;
  userId?: string | null;
  alt?: string;
  className?: string;
  fallback?: React.ReactNode;
}

/**
 * Resilient thumbnail image with IndexedDB Drive thumbnail cache (0ms load),
 * automatic expired googleusercontent.com self-healing, Kirito Media API proxy retry,
 * and multi-source fallback.
 */
export function SmartThumb({
  src,
  fallbackSrcs,
  referer,
  driveFileId,
  userId,
  alt = '',
  className = '',
  fallback = null,
}: SmartThumbProps) {
  const [cachedUrl, setCachedUrl] = useState<string | null>(null);
  const [refreshedUrl, setRefreshedUrl] = useState<string | null>(null);
  const triedDriveRefreshRef = useRef<string | null>(null);
  const refreshedObjectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    setCachedUrl(null);
    setRefreshedUrl(null);
    if (refreshedObjectUrlRef.current) {
      URL.revokeObjectURL(refreshedObjectUrlRef.current);
      refreshedObjectUrlRef.current = null;
    }
    if (!driveFileId) return;

    let cancelled = false;
    let localObjUrl: string | null = null;
    getCachedDriveThumbnailBlob(driveFileId)
      .then((blob) => {
        if (cancelled || !blob) return;
        localObjUrl = URL.createObjectURL(blob);
        setCachedUrl(localObjUrl);
      })
      .catch(() => {
        // Ignore cache read error
      });

    return () => {
      cancelled = true;
      if (localObjUrl) {
        URL.revokeObjectURL(localObjUrl);
      }
    };
  }, [driveFileId]);

  useEffect(() => {
    return () => {
      if (refreshedObjectUrlRef.current) {
        URL.revokeObjectURL(refreshedObjectUrlRef.current);
        refreshedObjectUrlRef.current = null;
      }
    };
  }, []);

  const candidates = useMemo(() => {
    const rawList = [cachedUrl, refreshedUrl, src, ...(fallbackSrcs || [])].filter(
      (u): u is string => Boolean(u && u.trim())
    );
    const expanded: string[] = [];
    const seen = new Set<string>();
    for (const u of rawList) {
      if (!seen.has(u)) {
        seen.add(u);
        expanded.push(u);
      }
      if (!u.startsWith('blob:') && shouldProxyMediaUrl(u)) {
        const proxied = buildMediaProxyUrl(u, { referer });
        if (!seen.has(proxied)) {
          seen.add(proxied);
          expanded.push(proxied);
        }
      }
    }
    return expanded;
  }, [cachedUrl, refreshedUrl, src, fallbackSrcs, referer]);

  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
  }, [candidates]);

  const activeSrc = candidates[idx];

  const handleLoad = () => {
    if (
      driveFileId &&
      activeSrc &&
      !cachedUrl &&
      !activeSrc.includes('googleusercontent.com') &&
      !activeSrc.startsWith('blob:')
    ) {
      void cacheDriveThumbnailFromUrl(driveFileId, activeSrc);
    }
  };

  const handleError = () => {
    const nextIdx = idx + 1;
    const isExpiredDriveThumb = Boolean(activeSrc && activeSrc.includes('googleusercontent.com'));
    const exhaustedCandidates = nextIdx >= candidates.length;

    if (
      driveFileId &&
      (isExpiredDriveThumb || exhaustedCandidates) &&
      triedDriveRefreshRef.current !== driveFileId
    ) {
      triedDriveRefreshRef.current = driveFileId;
      void resolveFreshDriveThumbnail(driveFileId, userId).then((res) => {
        if (!res) return;
        if (res.blob) {
          if (refreshedObjectUrlRef.current) {
            URL.revokeObjectURL(refreshedObjectUrlRef.current);
          }
          const objUrl = URL.createObjectURL(res.blob);
          refreshedObjectUrlRef.current = objUrl;
          setRefreshedUrl(objUrl);
        } else if (res.remoteUrl) {
          setRefreshedUrl(res.remoteUrl);
        }
      });
    }

    setIdx(nextIdx);
  };

  if (!activeSrc) {
    return <>{fallback}</>;
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      decoding="async"
      onLoad={handleLoad}
      onError={handleError}
      className={className}
    />
  );
}
