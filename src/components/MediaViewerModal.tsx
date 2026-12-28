import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  RotateCw,
  Play,
  Pause,
  Download,
  ExternalLink,
  Copy,
  FileText,
  Film,
  Image as ImageIcon,
  Link2,
  StickyNote,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Sparkles,
  Music,
  Layers,
  RefreshCw,
  CloudUpload,
  CheckCircle2,
  Trash2,
  MoreHorizontal,
} from 'lucide-react';
import type { ExtractedMediaItem, SavedItem } from '../types/pinora';
import {
  deleteLocalBlob,
  extractYouTubeId,
  isAudioItem,
  isMarkdownItem,
  isOfficeDocumentItem,
  isShortcutFile,
  isTextPreviewableItem,
  parseShortcutBlobToUrl,
  resolvePlayableMediaUrl,
  resolveSlideMediaUrl,
} from '../services/mediaService';
import {
  deleteDriveFile,
  fetchGoogleSheetData,
  getDriveToken,
  GoogleSheetsFetchError,
  refreshDriveTokenFromServer,
  type GoogleSheetDataResult,
} from '../services/googleDriveService';
import { AudioWaveformPlayer } from './AudioWaveformPlayer';
import { MarkdownPreview } from './MarkdownPreview';
import { AiAssistantModal } from './AiAssistantModal';
import { GoogleWorkspaceViewer } from './GoogleWorkspaceViewer';
import {
  buildMediaProxyUrl,
  detectPlatformFromUrl,
  extractGoogleDocId,
  extractGoogleFormEditId,
  extractGoogleSheetId,
  extractGoogleSlidesId,
  fetchLinkPreview,
  getGoogleFormEmbedUrl,
  getPlatformDisplayName,
  getWebAppDisplayInfo,
  isNonMediaWebAppUrl,
  shouldProxyMediaUrl,
} from '../services/linkPreviewService';
import { SmartThumb } from './SmartThumb';

interface MediaViewerModalProps {
  item: SavedItem | null;
  userId?: string | null;
  previewFile?: File | null;
  driveConnected?: boolean;
  onReconnectGoogle?: () => void;
  archivingProgress?: {
    current: number;
    total: number;
    pct: number;
    phase?: 'downloading' | 'uploading';
  } | null;
  onArchiveToDrive?: (item: SavedItem) => Promise<SavedItem | null>;
  onClose: () => void;
  onCopy: (text: string, label?: string) => void;
  onEdit?: (item: SavedItem) => void;
  onDelete?: (item: SavedItem) => void;
  onUpdateItem?: (updated: SavedItem) => void;
  onOpenAiSettings?: () => void;
  onSaveAiMarkdown?: (title: string, markdown: string, sourceItem: SavedItem) => Promise<void> | void;
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const AMBIENT_STORAGE_KEY = 'pinora_ambient_light_v1';

export function MediaViewerModal({
  item,
  userId,
  previewFile,
  driveConnected,
  onReconnectGoogle,
  archivingProgress,
  onArchiveToDrive,
  onClose,
  onCopy,
  onEdit,
  onDelete,
  onUpdateItem,
  onOpenAiSettings,
  onSaveAiMarkdown,
  onPrev,
  onNext,
  hasPrev,
  hasNext,
}: MediaViewerModalProps) {
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [driveFallbackUrl, setDriveFallbackUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{
    pct: number;
    loadedMB: number;
    totalMB: number;
  } | null>(null);
  const [videoError, setVideoError] = useState(false);
  const [textPreviewContent, setTextPreviewContent] = useState<string | null>(null);
  const [textPreviewTruncated, setTextPreviewTruncated] = useState(false);
  const [markdownViewMode, setMarkdownViewMode] = useState<'preview' | 'raw'>('preview');
  const [shortcutExtractedUrl, setShortcutExtractedUrl] = useState<string | null>(null);
  const [docxLoading, setDocxLoading] = useState(false);
  const [docxError, setDocxError] = useState(false);
  const docxContainerRef = useRef<HTMLDivElement | null>(null);
  const [sheetData, setSheetData] = useState<GoogleSheetDataResult | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetError, setSheetError] = useState<{
    code: string;
    message: string;
    activationUrl?: string;
  } | null>(null);
  const [sheetActiveTab, setSheetActiveTab] = useState<string | undefined>(undefined);
  const [sheetRefreshTick, setSheetRefreshTick] = useState(0);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const [ambientEnabled, setAmbientEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem(AMBIENT_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  });
  const [ambientCanvasActive, setAmbientCanvasActive] = useState(false);

  // Multi-slide / social media extraction state
  const [slideIndex, setSlideIndex] = useState(0);
  const [slideImgUseProxy, setSlideImgUseProxy] = useState(false);
  const [slideImgError, setSlideImgError] = useState(false);
  const [slideVideoError, setSlideVideoError] = useState(false);
  const [slideResolvedUrl, setSlideResolvedUrl] = useState<string | null>(null);
  const [slideLoadingDrive, setSlideLoadingDrive] = useState(false);
  const [liveMediaItems, setLiveMediaItems] = useState<ExtractedMediaItem[] | null>(null);
  const [extractingLive, setExtractingLive] = useState(false);
  const [extractNotice, setExtractNotice] = useState<string | null>(null);

  // Smooth zoom & pan state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [isWheeling, setIsWheeling] = useState(false);

  const [videoFeedback, setVideoFeedback] = useState<{
    kind: 'seek-back' | 'seek-forward' | 'play' | 'pause';
    seconds?: number;
    id: number;
  } | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ambientCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const wheelTimerRef = useRef<number | null>(null);
  const touchSwipeRef = useRef<{ x: number; y: number } | null>(null);
  const autoExtractedIdsRef = useRef<Set<string>>(new Set());
  const autoConvertedShortcutIdsRef = useRef<Set<string>>(new Set());
  const videoFeedbackTimerRef = useRef<number | null>(null);
  const lastVideoTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);

  const toggleAmbient = () => {
    setAmbientEnabled((prev) => {
      const next = !prev;
      localStorage.setItem(AMBIENT_STORAGE_KEY, String(next));
      return next;
    });
  };

  const onCloseRef = useRef(onClose);
  const onPrevRef = useRef(onPrev);
  const onNextRef = useRef(onNext);
  onCloseRef.current = onClose;
  onPrevRef.current = onPrev;
  onNextRef.current = onNext;

  const itemId = item?.id ?? null;

  const isHostedLocalOrCloudFile = Boolean(
    previewFile || item?.driveFileId || item?.localMediaId || item?.storagePath
  );
  const isExternalWebItem = Boolean(
    item && !isHostedLocalOrCloudFile && item.url && /^https?:\/\//i.test(item.url)
  );
  const ytId = item?.url ? extractYouTubeId(item.url) : null;
  const isYouTubeShorts = Boolean(item?.url && /youtube\.com\/shorts\//i.test(item.url));

  const activeMediaItems = useMemo<ExtractedMediaItem[]>(() => {
    if (!item || ytId || previewFile) return [];
    const list = liveMediaItems ?? item.mediaItems ?? [];
    const playable = list.filter((m) => Boolean(m?.url || m?.driveFileId || m?.localMediaId));
    if (isHostedLocalOrCloudFile && playable.length <= 1) return [];
    return playable;
  }, [item, isHostedLocalOrCloudFile, ytId, previewFile, liveMediaItems]);

  const safeSlideIndex =
    activeMediaItems.length > 0 ? Math.min(slideIndex, activeMediaItems.length - 1) : 0;
  const activeSlide = activeMediaItems[safeSlideIndex] ?? null;

  const canZoomCurrentView = Boolean(
    (item?.type === 'image' && mediaUrl && !activeSlide) ||
      (activeSlide && activeSlide.kind === 'image' && !slideImgError)
  );

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const clampPan = (x: number, y: number, targetZoom: number) => {
    if (targetZoom <= 1 || !stageRef.current) return { x: 0, y: 0 };
    const stageRect = stageRef.current.getBoundingClientRect();
    const imgEl = stageRef.current.querySelector('[data-zoom-image="true"]') as HTMLElement | null;
    const baseW = imgEl?.offsetWidth || stageRect.width;
    const baseH = imgEl?.offsetHeight || stageRect.height;
    const maxX = Math.max(0, (baseW * targetZoom - Math.min(baseW, stageRect.width)) / 2);
    const maxY = Math.max(0, (baseH * targetZoom - Math.min(baseH, stageRect.height)) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  };

  const applyZoom = (nextZoom: number, focalClientX?: number, focalClientY?: number) => {
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +nextZoom.toFixed(3)));
    if (clamped <= 1) {
      setZoom(clamped);
      setPan({ x: 0, y: 0 });
      return;
    }

    if (focalClientX !== undefined && focalClientY !== undefined && stageRef.current) {
      const imgEl = stageRef.current.querySelector('[data-zoom-image="true"]') as HTMLElement | null;
      const refRect = imgEl ? imgEl.getBoundingClientRect() : stageRef.current.getBoundingClientRect();
      const cx = refRect.left + refRect.width / 2 - pan.x;
      const cy = refRect.top + refRect.height / 2 - pan.y;
      const dx = focalClientX - cx;
      const dy = focalClientY - cy;
      const ratio = clamped / zoom;
      setPan((prev) => clampPan(dx - (dx - prev.x) * ratio, dy - (dy - prev.y) * ratio, clamped));
    } else {
      setPan((prev) => clampPan(prev.x, prev.y, clamped));
    }
    setZoom(clamped);
  };

  // Reset slide-specific states when switching slides
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSlideImgUseProxy(false);
    setSlideImgError(false);
    setSlideVideoError(false);
  }, [safeSlideIndex, itemId]);

  // Resolve archived Drive / IndexedDB blob for the active slide so it never expires
  useEffect(() => {
    if (!activeSlide || (!activeSlide.driveFileId && !activeSlide.localMediaId)) {
      setSlideResolvedUrl(null);
      setSlideLoadingDrive(false);
      return;
    }
    let cancelled = false;
    let revokeFn: (() => void) | undefined;
    const controller = new AbortController();
    setSlideLoadingDrive(true);
    setSlideResolvedUrl(null);

    resolveSlideMediaUrl(activeSlide, userId, { signal: controller.signal })
      .then(({ url, revoke }) => {
        if (cancelled) {
          revoke?.();
          return;
        }
        revokeFn = revoke;
        setSlideResolvedUrl(url);
        setSlideLoadingDrive(false);
      })
      .catch(() => {
        if (!cancelled) {
          setSlideResolvedUrl(null);
          setSlideLoadingDrive(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      revokeFn?.();
    };
  }, [activeSlide?.driveFileId, activeSlide?.localMediaId, safeSlideIndex, itemId, userId]);

  useEffect(() => {
    if (!item) {
      setMediaUrl(null);
      setDriveFallbackUrl(null);
      setLiveMediaItems(null);
      return;
    }

    setZoom(1);
    setPan({ x: 0, y: 0 });
    setIsPanning(false);
    setVideoError(false);
    setAmbientCanvasActive(false);
    setDriveFallbackUrl(null);
    setDownloadProgress(null);
    setSlideIndex(0);
    setSlideImgUseProxy(false);
    setSlideImgError(false);
    setSlideVideoError(false);
    setLiveMediaItems(null);
    setExtractingLive(false);
    setExtractNotice(null);
    setAiModalOpen(false);
    setMobileMenuOpen(false);

    if (previewFile) {
      const objUrl = URL.createObjectURL(previewFile);
      setMediaUrl(objUrl);
      setLoading(false);
      return () => {
        URL.revokeObjectURL(objUrl);
      };
    }

    // External web/social link with extracted mediaItems or rich link card doesn't need Drive/IDB blob loading
    if (!item.driveFileId && !item.localMediaId && !item.storagePath && item.url && /^https?:\/\//i.test(item.url)) {
      setMediaUrl(item.url);
      setLoading(false);
      // Auto-extract media once for older saved links that don't have mediaItems yet
      const hasYt = Boolean(extractYouTubeId(item.url));
      const hasSavedMedia = Boolean(item.mediaItems && item.mediaItems.length > 0);
      const isWebApp = isNonMediaWebAppUrl(item.url);
      if (!hasYt && !hasSavedMedia && !isWebApp && !autoExtractedIdsRef.current.has(item.id)) {
        autoExtractedIdsRef.current.add(item.id);
        let cancelledAuto = false;
        setExtractingLive(true);
        fetchLinkPreview(item.url, { forceRefresh: false })
          .then((res) => {
            if (cancelledAuto) return;
            if (res.mediaItems && res.mediaItems.length > 0) {
              setLiveMediaItems(res.mediaItems);
              setSlideIndex(0);
              if (onUpdateItem) {
                onUpdateItem({
                  ...item,
                  title: item.title || res.title || item.title,
                  subtitle: item.subtitle || res.description,
                  thumbnail: item.thumbnail || res.image,
                  mediaItems: res.mediaItems,
                  mediaReferer: res.finalUrl || item.url,
                  type:
                    res.mediaType === 'video'
                      ? 'video'
                      : item.type === 'video'
                      ? 'link'
                      : item.type,
                });
              }
              if (res.warning) setExtractNotice(res.warning);
            }
          })
          .catch(() => {
            // Keep rich link card fallback silently
          })
          .finally(() => {
            if (!cancelledAuto) setExtractingLive(false);
          });
        return () => {
          cancelledAuto = true;
        };
      }
      return;
    }

    let revokeFn: (() => void) | undefined;
    let cancelled = false;
    const controller = new AbortController();

    setLoading(true);
    resolvePlayableMediaUrl(item, userId, {
      signal: controller.signal,
      onProgress: (pct, loadedMB, totalMB) => {
        if (!cancelled) {
          setDownloadProgress({ pct, loadedMB, totalMB });
        }
      },
    })
      .then(({ url, revoke, driveFallbackUrl: fb }) => {
        if (cancelled) {
          revoke?.();
          return;
        }
        revokeFn = revoke;
        setMediaUrl(url);
        setDriveFallbackUrl(fb ?? null);
        setDownloadProgress(null);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setMediaUrl(null);
          setDriveFallbackUrl(null);
          setDownloadProgress(null);
          setLoading(false);
          setVideoError(true);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      revokeFn?.();
    };
    // Depend on stable itemId, userId & previewFile so unrelated parent re-renders NEVER interrupt video playback!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId, userId, previewFile]);

  // Load text/code file preview (capped at 200 KB) when viewing text-based files
  useEffect(() => {
    setTextPreviewContent(null);
    setTextPreviewTruncated(false);
    setMarkdownViewMode('preview');
    if (!item || !mediaUrl || !isHostedLocalOrCloudFile) return;
    if (!isTextPreviewableItem(item)) return;
    let cancelled = false;
    fetch(mediaUrl)
      .then((res) => (res.ok ? res.blob() : null))
      .then(async (blob) => {
        if (!blob || cancelled) return;
        const maxBytes = 200 * 1024;
        const truncated = blob.size > maxBytes;
        const slice = truncated ? blob.slice(0, maxBytes) : blob;
        const text = await slice.text();
        if (!cancelled) {
          setTextPreviewContent(text);
          setTextPreviewTruncated(truncated);
        }
      })
      .catch(() => {
        // Fallback to download card
      });
    return () => {
      cancelled = true;
    };
  }, [itemId, mediaUrl, isHostedLocalOrCloudFile, item]);

  // Reset active sheet tab whenever the viewed item changes
  useEffect(() => {
    setSheetActiveTab(undefined);
    setSheetData(null);
    setSheetError(null);
  }, [itemId]);

  // Load Google Sheets live table via Sheets API v4 (works even when the Sheet is Restricted!)
  const activeSheetId =
    item && isExternalWebItem ? extractGoogleSheetId(item.url) : null;
  useEffect(() => {
    if (!activeSheetId) {
      setSheetLoading(false);
      return;
    }
    let cancelled = false;
    setSheetLoading(true);
    setSheetError(null);

    void (async () => {
      try {
        let token = getDriveToken(userId) || (await refreshDriveTokenFromServer(userId));
        if (!token) {
          throw new GoogleSheetsFetchError(
            'AUTH_REQUIRED',
            'กรุณาเชื่อมต่อบัญชี Google เพื่อดูตารางคำตอบจาก Google Sheets'
          );
        }
        try {
          const data = await fetchGoogleSheetData(activeSheetId, token, sheetActiveTab);
          if (!cancelled) {
            setSheetData(data);
            setSheetActiveTab(data.activeTabTitle);
          }
        } catch (err) {
          if (err instanceof GoogleSheetsFetchError && err.code === 'AUTH_EXPIRED') {
            const renewed = await refreshDriveTokenFromServer(userId);
            if (!renewed) throw err;
            const data = await fetchGoogleSheetData(activeSheetId, renewed, sheetActiveTab);
            if (!cancelled) {
              setSheetData(data);
              setSheetActiveTab(data.activeTabTitle);
            }
          } else {
            throw err;
          }
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof GoogleSheetsFetchError) {
          setSheetError({
            code: err.code,
            message: err.message,
            activationUrl: err.activationUrl,
          });
        } else {
          setSheetError({
            code: 'FAILED',
            message:
              err instanceof Error
                ? err.message
                : 'ไม่สามารถโหลดข้อมูลจาก Google Sheets ได้',
          });
        }
      } finally {
        if (!cancelled) setSheetLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeSheetId, sheetActiveTab, sheetRefreshTick, userId]);

  // Extract target URL from uploaded Windows shortcut (.lnk / .url) files
  // and auto-convert them into clean link cards (deleting the old .lnk binary from Drive/local).
  useEffect(() => {
    setShortcutExtractedUrl(null);
    if (!item || !mediaUrl || !isHostedLocalOrCloudFile) return;
    if (!isShortcutFile(item)) return;
    let cancelled = false;
    fetch(mediaUrl)
      .then((res) => (res.ok ? res.blob() : null))
      .then(async (blob) => {
        if (!blob || cancelled) return;
        const foundUrl = await parseShortcutBlobToUrl(blob, item.fileName || item.title);
        if (cancelled || !foundUrl) return;
        setShortcutExtractedUrl(foundUrl);

        if (
          item.type !== 'link' &&
          !item.isEncrypted &&
          onUpdateItem &&
          !previewFile &&
          !autoConvertedShortcutIdsRef.current.has(item.id)
        ) {
          autoConvertedShortcutIdsRef.current.add(item.id);
          if (item.driveFileId && userId) {
            let token = getDriveToken(userId) || (await refreshDriveTokenFromServer(userId));
            if (token) {
              try {
                await deleteDriveFile(item.driveFileId, token);
              } catch (err) {
                if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
                  token = await refreshDriveTokenFromServer(userId);
                  if (token) {
                    await deleteDriveFile(item.driveFileId, token).catch(() => false);
                  }
                }
              }
            }
          }
          if (item.localMediaId) {
            await deleteLocalBlob(item.localMediaId);
          }
          if (cancelled) return;
          const platform = getPlatformDisplayName(
            detectPlatformFromUrl(foundUrl),
            foundUrl
          );
          let hostLabel = '';
          try {
            hostLabel = new URL(foundUrl).hostname.replace(/^www\./, '');
          } catch {
            hostLabel = '';
          }
          onUpdateItem({
            ...item,
            type: 'link',
            url: foundUrl,
            subtitle: platform || hostLabel || 'ลิงก์เว็บ',
            driveFileId: undefined,
            localMediaId: undefined,
            fileName: undefined,
            mimeType: undefined,
            fileSizeMB: undefined,
            isEncrypted: undefined,
            uploadStatus: undefined,
          });
        }
      })
      .catch(() => {
        // Ignore parse error
      });
    return () => {
      cancelled = true;
    };
  }, [itemId, mediaUrl, isHostedLocalOrCloudFile, item, onUpdateItem, previewFile, userId]);

  // Render .docx files directly client-side using docx-preview (works offline, in Vault, zero 401 errors)
  useEffect(() => {
    setDocxError(false);
    setDocxLoading(false);
    const el = docxContainerRef.current;
    if (el) el.innerHTML = '';
    if (!item || !mediaUrl || !isHostedLocalOrCloudFile) return;
    const isItemDocx =
      !(item.mimeType === 'application/pdf' || item.fileName?.toLowerCase().endsWith('.pdf')) &&
      !isAudioItem(item) &&
      ((item.fileName || item.title || '').toLowerCase().endsWith('.docx') ||
        (item.mimeType || '').toLowerCase().includes('officedocument.wordprocessingml'));
    if (!isItemDocx) return;

    let cancelled = false;
    setDocxLoading(true);
    void (async () => {
      try {
        const res = await fetch(mediaUrl);
        if (!res.ok) throw new Error('DOCX_FETCH_FAILED');
        const blob = await res.blob();
        if (cancelled || !docxContainerRef.current) return;
        const { renderAsync } = await import('docx-preview');
        if (cancelled || !docxContainerRef.current) return;
        docxContainerRef.current.innerHTML = '';
        await renderAsync(blob, docxContainerRef.current, undefined, {
          inWrapper: true,
          ignoreWidth: false,
          ignoreHeight: false,
          className: 'pinora-docx',
        });
      } catch {
        if (!cancelled) setDocxError(true);
      } finally {
        if (!cancelled) setDocxLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [itemId, mediaUrl, isHostedLocalOrCloudFile, item]);

  // Real-time low-res canvas ambient glow synced to live video frames (~20fps, <0.1ms/frame)
  const isPlayingHtmlVideo = Boolean(
    (!activeSlide && item?.type === 'video' && mediaUrl && !videoError && !ytId && isHostedLocalOrCloudFile) ||
      (activeSlide?.kind === 'video' && !slideVideoError)
  );

  const activeMediaCountRef = useRef(0);
  const safeSlideIdxRef = useRef(0);
  const isPlayingHtmlVideoRef = useRef(false);
  activeMediaCountRef.current = activeMediaItems.length;
  safeSlideIdxRef.current = safeSlideIndex;
  isPlayingHtmlVideoRef.current = isPlayingHtmlVideo;

  const showVideoFeedback = (kind: 'seek-back' | 'seek-forward' | 'play' | 'pause', deltaSeconds?: number) => {
    if (videoFeedbackTimerRef.current) {
      window.clearTimeout(videoFeedbackTimerRef.current);
    }
    setVideoFeedback((prev) => {
      const accumulate =
        deltaSeconds !== undefined &&
        prev &&
        prev.kind === kind &&
        prev.seconds !== undefined;
      return {
        kind,
        seconds: deltaSeconds !== undefined ? (accumulate ? prev.seconds! + Math.abs(deltaSeconds) : Math.abs(deltaSeconds)) : undefined,
        id: Date.now(),
      };
    });
    videoFeedbackTimerRef.current = window.setTimeout(() => {
      setVideoFeedback(null);
      videoFeedbackTimerRef.current = null;
    }, 750);
  };

  const seekVideoBy = (deltaSeconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    const current = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
    const nextTime = Math.max(0, Math.min(duration, current + deltaSeconds));
    try {
      video.currentTime = nextTime;
    } catch {
      // Ignore seek error if metadata not ready yet
    }
    showVideoFeedback(deltaSeconds < 0 ? 'seek-back' : 'seek-forward', deltaSeconds);
  };

  const toggleVideoPlayPause = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {      
      void video.play().catch(() => {});
      showVideoFeedback('play');
    } else {
      video.pause();
      showVideoFeedback('pause');
    }
  };

  const handleVideoTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.changedTouches.length !== 1) return;
    const touch = e.changedTouches[0];
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    // Exclude bottom control bar (~56px) so tapping native seekbar/play doesn't trigger double-tap seek
    if (touch.clientY > rect.bottom - 56) return;
    const relX = (touch.clientX - rect.left) / rect.width;
    const side: 'left' | 'right' | null = relX <= 0.35 ? 'left' : relX >= 0.65 ? 'right' : null;
    if (!side) {
      lastVideoTapRef.current = null;
      return;
    }
    const now = Date.now();
    if (lastVideoTapRef.current && lastVideoTapRef.current.side === side && now - lastVideoTapRef.current.time < 320) {
      e.preventDefault();
      seekVideoBy(side === 'left' ? -10 : 10);
      lastVideoTapRef.current = { time: now, side };
    } else {
      lastVideoTapRef.current = { time: now, side };
    }
  };

  const navigatePrevSlideOrItem = () => {
    if (activeMediaCountRef.current > 1 && safeSlideIdxRef.current > 0) {
      setSlideIndex((i) => Math.max(0, i - 1));
    } else if (onPrevRef.current) {
      onPrevRef.current();
    }
  };

  const navigateNextSlideOrItem = () => {
    if (
      activeMediaCountRef.current > 1 &&
      safeSlideIdxRef.current < activeMediaCountRef.current - 1
    ) {
      setSlideIndex((i) => Math.min(activeMediaCountRef.current - 1, i + 1));
    } else if (onNextRef.current) {
      onNextRef.current();
    }
  };

  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (isTyping) return;

      const hasActiveVideo = isPlayingHtmlVideoRef.current && Boolean(videoRef.current);
      if (hasActiveVideo) {
        const lower = e.key.toLowerCase();
        if (e.key === 'ArrowLeft' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          seekVideoBy(-10);
          return;
        }
        if (e.key === 'ArrowRight' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          seekVideoBy(10);
          return;
        }
        if (lower === 'j' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          seekVideoBy(-10);
          return;
        }
        if (lower === 'l' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          seekVideoBy(10);
          return;
        }
        if ((e.key === ' ' || e.code === 'Space' || lower === 'k') && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          toggleVideoPlayPause();
          return;
        }
        if (e.key === 'ArrowLeft' && e.shiftKey) {
          e.preventDefault();
          navigatePrevSlideOrItem();
          return;
        }
        if (e.key === 'ArrowRight' && e.shiftKey) {
          e.preventDefault();
          navigateNextSlideOrItem();
          return;
        }
      }

      if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(MAX_ZOOM, +(z * 1.2).toFixed(2)));
      }
      if (e.key === '-') {
        setZoom((z) => {
          const next = Math.max(MIN_ZOOM, +(z / 1.2).toFixed(2));
          if (next <= 1) setPan({ x: 0, y: 0 });
          return next;
        });
      }
      if (e.key === '0') {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
      if (e.key === 'ArrowLeft' && !hasActiveVideo) {
        navigatePrevSlideOrItem();
      }
      if (e.key === 'ArrowRight' && !hasActiveVideo) {
        navigateNextSlideOrItem();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [itemId, item]);

  useEffect(() => {
    if (!ambientEnabled || !item || !isPlayingHtmlVideo) {
      setAmbientCanvasActive(false);
      return;
    }
    const video = videoRef.current;
    const canvas = ambientCanvasRef.current;
    if (!video || !canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let rafId = 0;
    let lastDraw = 0;
    let tainted = false;

    const drawFrame = (now?: number) => {
      if (tainted) return;
      if (now !== undefined && now - lastDraw < 50) {
        if (!video.paused && !video.ended) {
          rafId = window.requestAnimationFrame(drawFrame);
        }
        return;
      }
      if (video.readyState >= 2 && video.videoWidth > 0) {
        try {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          setAmbientCanvasActive(true);
          lastDraw = now ?? performance.now();
        } catch {
          tainted = true;
          setAmbientCanvasActive(false);
          return;
        }
      }
      if (!video.paused && !video.ended) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const handleStart = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(drawFrame);
    };
    const handleSingleFrame = () => drawFrame();

    video.addEventListener('play', handleStart);
    video.addEventListener('playing', handleStart);
    video.addEventListener('loadeddata', handleSingleFrame);
    video.addEventListener('seeked', handleSingleFrame);
    if (!video.paused) handleStart();
    else handleSingleFrame();

    return () => {
      window.cancelAnimationFrame(rafId);
      video.removeEventListener('play', handleStart);
      video.removeEventListener('playing', handleStart);
      video.removeEventListener('loadeddata', handleSingleFrame);
      video.removeEventListener('seeked', handleSingleFrame);
    };
  }, [ambientEnabled, item, isPlayingHtmlVideo, safeSlideIndex]);

  const wheelStateRef = useRef({ canZoomCurrentView, zoom, applyZoom });
  wheelStateRef.current = { canZoomCurrentView, zoom, applyZoom };

  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl || !itemId) return;
    const onNativeWheel = (e: WheelEvent) => {
      const { canZoomCurrentView: canZoom, zoom: curZoom, applyZoom: doZoom } = wheelStateRef.current;
      if (!canZoom) return;
      const target = e.target as Element | null;
      // Allow normal scrolling inside caption box / filmstrip without hijacking into zoom
      if (target?.closest('[data-viewer-ui="true"], button, a, input, textarea')) return;
      e.preventDefault();
      setIsWheeling(true);
      if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = window.setTimeout(() => setIsWheeling(false), 120);

      const factor = Math.exp(-e.deltaY * 0.0018);
      doZoom(curZoom * factor, e.clientX, e.clientY);
    };
    stageEl.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => {
      stageEl.removeEventListener('wheel', onNativeWheel);
    };
  }, [itemId]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [mobileMenuOpen]);

  if (!item) return null;

  const isPdf =
    item.mimeType === 'application/pdf' ||
    item.fileName?.toLowerCase().endsWith('.pdf') ||
    item.title.toLowerCase().endsWith('.pdf');
  const isAudio = isAudioItem(item);
  const isOfficeDoc = !isPdf && !isAudio && isOfficeDocumentItem(item);
  const isDocx = Boolean(
    isOfficeDoc &&
      ((item.fileName || item.title || '').toLowerCase().endsWith('.docx') ||
        (item.mimeType || '').toLowerCase().includes('officedocument.wordprocessingml'))
  );
  const isShortcut = !isPdf && !isAudio && !isOfficeDoc && isShortcutFile(item);
  const isMarkdown = !isPdf && !isAudio && !isOfficeDoc && !isShortcut && isMarkdownItem(item);
  const isTextPreviewable = !isPdf && !isAudio && !isOfficeDoc && !isShortcut && isTextPreviewableItem(item);
  const officeExtBadge = (() => {
    const name = (item.fileName || item.title || '').toLowerCase();
    const ext = name.includes('.') ? name.split('.').pop() || 'DOC' : 'DOC';
    return ext.toUpperCase();
  })();
  const directDriveViewUrl =
    item.driveFileId && !item.isEncrypted
      ? `https://drive.google.com/file/d/${item.driveFileId}/view`
      : null;

  const refererUrl = item.mediaReferer || item.url;
  const activeSlideProxySrc = activeSlide
    ? slideResolvedUrl ||
      (shouldProxyMediaUrl(activeSlide.url)
        ? buildMediaProxyUrl(activeSlide.url, { referer: refererUrl })
        : activeSlide.url)
    : null;
  const activeSlideImageSrc = activeSlide
    ? slideResolvedUrl ||
      (slideImgUseProxy && shouldProxyMediaUrl(activeSlide.url)
        ? buildMediaProxyUrl(activeSlide.url, { referer: refererUrl })
        : activeSlide.url)
    : null;
  const allSlidesArchivedToDrive =
    activeMediaItems.length > 0 && activeMediaItems.every((m) => Boolean(m.driveFileId));

  const aiMediaKind: 'audio' | 'video' | 'image' | 'pdf' | 'text' | 'note' | 'link' | null =
    ytId
      ? 'video'
      : activeSlide
      ? activeSlide.kind === 'video' && activeSlideProxySrc && !slideVideoError
        ? 'video'
        : activeSlide.kind === 'image' && activeSlideImageSrc && !slideImgError
        ? 'image'
        : activeSlide.kind === 'audio' && activeSlideProxySrc
        ? 'audio'
        : null
      : item.type === 'note'
      ? 'note'
      : isAudio && mediaUrl && isHostedLocalOrCloudFile
      ? 'audio'
      : item.type === 'video' && mediaUrl && isHostedLocalOrCloudFile
      ? 'video'
      : item.type === 'image' && mediaUrl && isHostedLocalOrCloudFile
      ? 'image'
      : isPdf && mediaUrl && isHostedLocalOrCloudFile
      ? 'pdf'
      : isTextPreviewable && textPreviewContent !== null
      ? 'text'
      : isExternalWebItem
      ? 'link'
      : null;

  const aiTargetUrl = activeSlide
    ? activeSlide.kind === 'image'
      ? activeSlideImageSrc
      : activeSlideProxySrc
    : mediaUrl;

  const handleExtractLiveMedia = async () => {
    if (!item.url || extractingLive) return;
    setExtractingLive(true);
    setExtractNotice(null);
    try {
      const res = await fetchLinkPreview(item.url, { forceRefresh: true });
      if (res.mediaItems && res.mediaItems.length > 0) {
        setLiveMediaItems(res.mediaItems);
        setSlideIndex(0);
        if (onUpdateItem) {
          onUpdateItem({
            ...item,
            title: item.title || res.title || item.title,
            subtitle: item.subtitle || res.description,
            thumbnail: item.thumbnail || res.image,
            mediaItems: res.mediaItems,
            mediaReferer: res.finalUrl || item.url,
            type: res.mediaType === 'video' ? 'video' : item.type === 'video' ? 'link' : item.type,
          });
        }
        if (res.warning) setExtractNotice(res.warning);
      } else {
        setExtractNotice(
          res.warning || 'ไม่พบไฟล์รูปหรือวิดีโอสาธารณะเพิ่มเติมในลิงก์นี้ (อาจเป็นโพสต์ส่วนตัวที่ต้องล็อกอิน)'
        );
      }
    } catch {
      setExtractNotice('ดึงสื่อไม่สำเร็จในขณะนี้ กรุณากดเปิดโพสต์ต้นฉบับแทน');
    } finally {
      setExtractingLive(false);
    }
  };

  const handleDownload = () => {
    if (activeSlide) {
      const ext =
        activeSlide.ext ||
        (activeSlide.kind === 'video' ? 'mp4' : activeSlide.kind === 'audio' ? 'mp3' : 'jpg');
      const dlName =
        activeSlide.fileName ||
        `${item.title.slice(0, 48)}${activeMediaItems.length > 1 ? `_${safeSlideIndex + 1}` : ''}.${ext}`;
      const href = slideResolvedUrl
        ? slideResolvedUrl
        : shouldProxyMediaUrl(activeSlide.url)
        ? buildMediaProxyUrl(activeSlide.url, {
            referer: refererUrl,
            download: true,
            filename: dlName,
          })
        : activeSlide.url;
      const a = document.createElement('a');
      a.href = href;
      a.download = dlName;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
      return;
    }
    if (!mediaUrl) return;
    const a = document.createElement('a');
    a.href = mediaUrl;
    a.download = item.fileName || item.title;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canZoomCurrentView || zoom <= 1) return;
    if (e.button !== 0) return;
    const target = e.target as Element | null;
    if (target?.closest('[data-viewer-ui="true"], button, a, input, textarea, video, audio')) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPanning(true);
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPanning || !panStartRef.current) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    setPan(clampPan(panStartRef.current.panX + dx, panStartRef.current.panY + dy, zoom));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPanning) return;
    setIsPanning(false);
    panStartRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer already released
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!canZoomCurrentView) return;
    const target = e.target as Element | null;
    // Only zoom when double-clicking directly on the main viewed image (never on < > arrows, thumbnails, or buttons)
    if (!target?.closest('[data-zoom-image="true"]')) return;
    e.stopPropagation();
    if (zoom > 1.05) {
      resetView();
    } else {
      applyZoom(2.2, e.clientX, e.clientY);
    }
  };

  const platformName = item.url
    ? getPlatformDisplayName(detectPlatformFromUrl(item.url), item.url)
    : undefined;

  const canDownloadCurrent = Boolean(
    activeSlide ||
      (mediaUrl &&
        isHostedLocalOrCloudFile &&
        (item.type === 'image' || item.type === 'video' || item.type === 'audio' || item.type === 'file'))
  );

  const currentDriveFileId =
    activeSlide?.driveFileId ||
    item.driveFileId ||
    activeMediaItems.find((m) => m.driveFileId)?.driveFileId;

  const handleSmartCopy = () => {
    if (item.url) onCopy(item.url);
    else if (item.content) onCopy(item.content, 'คัดลอกเนื้อหาแล้ว');
    else onCopy(item.title, 'คัดลอกชื่อรายการแล้ว');
  };

  return (
    <div
      data-keep-dark="true"
      className="fixed inset-0 z-[70] flex flex-col bg-black/95 backdrop-blur-xl select-none"
    >
      {/* Top Toolbar */}
      <div className="relative z-30 flex items-center justify-between gap-2 sm:gap-3 px-2.5 sm:px-6 py-2.5 sm:py-3.5 border-b border-white/10 bg-[#0C0D11]/95">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-white/10 text-zinc-200 flex items-center justify-center shrink-0">
            {activeMediaItems.length > 1 ? (
              <Layers className="w-4 h-4" />
            ) : item.type === 'image' ? (
              <ImageIcon className="w-4 h-4" />
            ) : item.type === 'video' ? (
              <Film className="w-4 h-4" />
            ) : isAudio ? (
              <Music className="w-4 h-4" />
            ) : item.type === 'file' ? (
              <FileText className="w-4 h-4" />
            ) : item.type === 'link' ? (
              <Link2 className="w-4 h-4" />
            ) : (
              <StickyNote className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-[13px] sm:text-[14px] text-white truncate">{item.title}</h3>
            <p className="text-[11px] sm:text-[11.5px] text-zinc-400 truncate">
              {activeMediaItems.length > 1
                ? `หน้า ${safeSlideIndex + 1} / ${activeMediaItems.length}${platformName ? ` • ${platformName}` : ''}`
                : item.fileSizeMB && isHostedLocalOrCloudFile
                ? `${item.fileSizeMB.toFixed(2)} MB`
                : platformName || item.subtitle || item.createdAt}
              {item.duration && (item.type === 'video' || isAudio) && isHostedLocalOrCloudFile
                ? ` • ${item.duration}`
                : ''}
              {item.localOnlyReason ? ` • ${item.localOnlyReason}` : ''}
            </p>
          </div>
        </div>

        {/* Clean Unified Toolbar (never overflows or overlaps across desktop & mobile) */}
        <div className="flex items-center gap-1.5 shrink-0">
          {canZoomCurrentView && (
            <div className="hidden lg:flex items-center gap-0.5 bg-white/10 rounded-xl px-1 py-1 border border-white/10 mr-0.5">
              <button
                type="button"
                aria-label="ซูมออก"
                onClick={() => applyZoom(zoom / 1.25)}
                className="p-1 rounded-lg text-zinc-200 hover:bg-white/15"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11.5px] font-medium text-zinc-100 w-10 text-center tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="ซูมเข้า"
                onClick={() => applyZoom(zoom * 1.25)}
                className="p-1 rounded-lg text-zinc-200 hover:bg-white/15"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="รีเซ็ตซูม"
                onClick={resetView}
                className="p-1 rounded-lg text-zinc-300 hover:bg-white/15"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {aiMediaKind && !previewFile && onOpenAiSettings && (
            <button
              type="button"
              onClick={() => setAiModalOpen(true)}
              title="ใช้ Pinora AI วิเคราะห์ / ถอดเสียง / สรุปไฟล์นี้"
              aria-label="Pinora AI"
              className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-200 text-[12px] font-semibold inline-flex items-center gap-1 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI</span>
            </button>
          )}

          {canDownloadCurrent ? (
            <button
              type="button"
              aria-label="ดาวน์โหลด"
              onClick={handleDownload}
              className="hidden sm:inline-flex px-3 py-1.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[12px] font-semibold items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{activeMediaItems.length > 1 ? 'ดาวน์โหลด' : 'ดาวน์โหลด'}</span>
            </button>
          ) : (
            item.url && /^https?:\/\//i.test(item.url) && (
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="เปิดต้นฉบับ"
                className="hidden sm:inline-flex px-3 py-1.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[12px] font-semibold items-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>เปิดต้นฉบับ</span>
              </a>
            )
          )}

          <div className="relative" ref={mobileMenuRef}>
            <button
              type="button"
              aria-label="ตัวเลือกเพิ่มเติม"
              title="ตัวเลือกเพิ่มเติม"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className={`p-2 rounded-xl border transition-colors ${
                mobileMenuOpen
                  ? 'bg-white/20 border-white/25 text-white'
                  : 'bg-white/10 border-transparent text-zinc-200 hover:bg-white/20'
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {mobileMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-[90] bg-black/25"
                  onClick={() => setMobileMenuOpen(false)}
                />
                <div className="fixed right-3 sm:right-6 top-[56px] w-56 rounded-2xl bg-zinc-900/95 backdrop-blur-xl border border-white/15 shadow-2xl py-1.5 z-[95]">
                  {canDownloadCurrent && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        handleDownload();
                      }}
                      className="sm:hidden w-full px-3.5 py-2.5 text-left text-[13px] text-zinc-100 hover:bg-white/10 flex items-center gap-2.5 transition-colors"
                    >
                      <Download className="w-4 h-4 text-zinc-400 shrink-0" />
                      <span>{activeMediaItems.length > 1 ? 'ดาวน์โหลดหน้านี้' : 'ดาวน์โหลด'}</span>
                    </button>
                  )}

                  {item.url && /^https?:\/\//i.test(item.url) && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setMobileMenuOpen(false)}
                      className="w-full px-3.5 py-2.5 text-left text-[13px] text-zinc-100 hover:bg-white/10 flex items-center gap-2.5 transition-colors"
                    >
                      <ExternalLink className="w-4 h-4 text-zinc-400 shrink-0" />
                      <span>เปิดต้นฉบับ</span>
                    </a>
                  )}

                  {!previewFile && activeMediaItems.length > 0 && !allSlidesArchivedToDrive && onArchiveToDrive && (
                    <button
                      type="button"
                      disabled={Boolean(archivingProgress)}
                      onClick={async () => {
                        setMobileMenuOpen(false);
                        const targetItem: SavedItem =
                          liveMediaItems && liveMediaItems.length > 0
                            ? { ...item, mediaItems: liveMediaItems }
                            : item;
                        const updated = await onArchiveToDrive(targetItem);
                        if (updated?.mediaItems) {
                          setLiveMediaItems(updated.mediaItems);
                        }
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[13px] text-sky-200 hover:bg-sky-500/15 flex items-center gap-2.5 disabled:opacity-60 transition-colors"
                    >
                      {archivingProgress ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <CloudUpload className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {archivingProgress
                          ? archivingProgress.phase === 'downloading'
                            ? `ดึงไฟล์ ${archivingProgress.current}/${archivingProgress.total}...`
                            : `${archivingProgress.current}/${archivingProgress.total} (${archivingProgress.pct}%)`
                          : 'เก็บลง Google Drive'}
                      </span>
                    </button>
                  )}

                  {!previewFile && !(activeMediaItems.length > 0 && !allSlidesArchivedToDrive) && currentDriveFileId && (
                    <a
                      href={`https://drive.google.com/file/d/${currentDriveFileId}/view`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setMobileMenuOpen(false)}
                      className="w-full px-3.5 py-2.5 text-left text-[13px] text-emerald-300 hover:bg-emerald-500/15 flex items-center gap-2.5 transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>เปิดใน Google Drive</span>
                    </a>
                  )}

                  {(item.url || item.content || item.title) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        handleSmartCopy();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[13px] text-zinc-100 hover:bg-white/10 flex items-center gap-2.5 transition-colors"
                    >
                      <Copy className="w-4 h-4 text-zinc-400 shrink-0" />
                      <span>{item.url ? 'คัดลอกลิงก์' : 'คัดลอกเนื้อหา'}</span>
                    </button>
                  )}

                  {(item.type === 'image' || item.type === 'video' || Boolean(item.thumbnail) || Boolean(activeSlide)) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        toggleAmbient();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[13px] text-zinc-100 hover:bg-white/10 flex items-center gap-2.5 transition-colors"
                    >
                      <Sparkles className={`w-4 h-4 shrink-0 ${ambientEnabled ? 'text-amber-300' : 'text-zinc-400'}`} />
                      <span>{ambientEnabled ? 'ปิดแสงรอบจอ' : 'เปิดแสงรอบจอ'}</span>
                    </button>
                  )}

                  {onEdit && !previewFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onEdit(item);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[13px] text-zinc-100 hover:bg-white/10 flex items-center gap-2.5 transition-colors"
                    >
                      <Pencil className="w-4 h-4 text-zinc-400 shrink-0" />
                      <span>แก้ไข / ย้าย</span>
                    </button>
                  )}

                  {onDelete && !previewFile && (
                    <>
                      <div className="my-1 border-t border-white/10" />
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onDelete(item);
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-[13px] text-rose-400 hover:bg-rose-500/15 flex items-center gap-2.5 transition-colors"
                      >
                        <Trash2 className="w-4 h-4 shrink-0" />
                        <span>ย้ายไปถังขยะ</span>
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            aria-label="ปิดหน้าต่างดูสื่อ"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Viewer Stage */}
      <div
        ref={stageRef}
        className={`relative flex-1 flex flex-col items-center justify-center p-3 sm:p-6 ${
          canZoomCurrentView
            ? `overflow-hidden touch-none ${
                zoom > 1 ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
              }`
            : 'overflow-auto'
        }`}
        onClick={(e) => {
          if (e.target === e.currentTarget && zoom <= 1) onClose();
        }}
        onDoubleClick={handleDoubleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onTouchStart={(e) => {
          const target = e.target as Element | null;
          if (zoom > 1 || e.touches.length !== 1 || target?.closest('video, audio')) {
            touchSwipeRef.current = null;
            return;
          }
          touchSwipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          if (!touchSwipeRef.current || zoom > 1 || e.changedTouches.length !== 1) return;
          const dx = e.changedTouches[0].clientX - touchSwipeRef.current.x;
          const dy = e.changedTouches[0].clientY - touchSwipeRef.current.y;
          touchSwipeRef.current = null;
          if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
          if (dx < 0) {
            if (activeMediaItems.length > 1 && safeSlideIndex < activeMediaItems.length - 1) {
              setSlideIndex((i) => Math.min(activeMediaItems.length - 1, i + 1));
            } else if (hasNext && onNext) {
              onNext();
            }
          } else {
            if (activeMediaItems.length > 1 && safeSlideIndex > 0) {
              setSlideIndex((i) => Math.max(0, i - 1));
            } else if (hasPrev && onPrev) {
              onPrev();
            }
          }
        }}
      >
        {/* Left/Right Navigation: navigates slides first if multi-slide, else navigates board items */}
        {(activeMediaItems.length > 1 ? safeSlideIndex > 0 || (hasPrev && onPrev) : hasPrev && onPrev) && (
          <button
            type="button"
            aria-label={activeMediaItems.length > 1 && safeSlideIndex > 0 ? 'หน้าก่อนหน้า' : 'รายการก่อนหน้า'}
            onClick={(e) => {
              e.stopPropagation();
              if (activeMediaItems.length > 1 && safeSlideIndex > 0) {
                setSlideIndex((i) => Math.max(0, i - 1));
              } else if (onPrev) {
                onPrev();
              }
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="fixed left-2 sm:left-5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-black/70 hover:bg-white/20 border border-white/15 text-white flex items-center justify-center shadow-xl transition-all"
          >
            <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
          </button>
        )}

        {(activeMediaItems.length > 1
          ? safeSlideIndex < activeMediaItems.length - 1 || (hasNext && onNext)
          : hasNext && onNext) && (
          <button
            type="button"
            aria-label={
              activeMediaItems.length > 1 && safeSlideIndex < activeMediaItems.length - 1
                ? 'หน้าถัดไป'
                : 'รายการถัดไป'
            }
            onClick={(e) => {
              e.stopPropagation();
              if (activeMediaItems.length > 1 && safeSlideIndex < activeMediaItems.length - 1) {
                setSlideIndex((i) => Math.min(activeMediaItems.length - 1, i + 1));
              } else if (onNext) {
                onNext();
              }
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="fixed right-2 sm:right-5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-black/70 hover:bg-white/20 border border-white/15 text-white flex items-center justify-center shadow-xl transition-all"
          >
            <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
          </button>
        )}

        {/* Ambient Light Backdrop Layer */}
        {ambientEnabled && !loading && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden flex items-center justify-center z-0">
            {activeSlide && activeSlide.kind === 'image' && activeSlideImageSrc && !slideImgError && (
              <img
                src={activeSlideImageSrc}
                alt=""
                aria-hidden="true"
                className="w-[82%] max-w-[1100px] h-[78%] object-contain scale-125 transition-opacity duration-500"
                style={{
                  filter: 'blur(90px) saturate(2) brightness(1.08)',
                  opacity: zoom > 1.25 ? 0.38 : 0.65,
                }}
              />
            )}
            {!activeSlide && item.type === 'image' && mediaUrl && (
              <img
                src={mediaUrl}
                alt=""
                aria-hidden="true"
                className="w-[82%] max-w-[1100px] h-[78%] object-contain scale-125 transition-opacity duration-500"
                style={{
                  filter: 'blur(90px) saturate(2) brightness(1.08)',
                  opacity: zoom > 1.25 ? 0.38 : 0.68,
                }}
              />
            )}
            {item.type === 'video' && ytId && (
              <img
                src={item.thumbnail || `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`}
                alt=""
                aria-hidden="true"
                className="w-[82%] max-w-[1050px] aspect-video object-cover scale-125 opacity-70"
                style={{ filter: 'blur(95px) saturate(2.1) brightness(1.08)' }}
              />
            )}
            {isPlayingHtmlVideo && (
              <>
                <canvas
                  ref={ambientCanvasRef}
                  width={64}
                  height={36}
                  aria-hidden="true"
                  className={`w-[84%] max-w-[1150px] h-[78%] object-contain scale-125 transition-opacity duration-300 ${
                    ambientCanvasActive ? 'opacity-75' : 'opacity-0'
                  }`}
                  style={{ filter: 'blur(95px) saturate(2.1) brightness(1.12)' }}
                />
                {!ambientCanvasActive && (activeSlide?.thumb || item.thumbnail) && (
                  <SmartThumb
                    src={activeSlide?.thumb || item.thumbnail}
                    referer={refererUrl}
                    alt=""
                    className="absolute w-[84%] max-w-[1150px] h-[78%] object-contain scale-125 opacity-65"
                  />
                )}
              </>
            )}
          </div>
        )}

        {loading ? (
          <div className="relative z-10 flex flex-col items-center gap-3.5 text-zinc-300 max-w-sm w-full px-6 text-center">
            <Loader2 className="w-8 h-8 animate-spin text-white" />
            {downloadProgress ? (
              <div className="w-full space-y-2">
                <div className="flex items-center justify-between text-[12.5px] text-zinc-200 font-medium tabular-nums">
                  <span>กำลังโหลดจาก Google Drive...</span>
                  <span>{downloadProgress.pct}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-white transition-all duration-150"
                    style={{ width: `${Math.max(3, downloadProgress.pct)}%` }}
                  />
                </div>
                <p className="text-[11.5px] text-zinc-400 tabular-nums">
                  {downloadProgress.loadedMB} / {downloadProgress.totalMB} MB • โหลดครั้งแรกครั้งเดียว รอบหน้าเปิดได้ทันที
                </p>
              </div>
            ) : (
              <p className="text-sm">
                {item.driveFileId && item.fileSizeMB
                  ? `กำลังเชื่อมต่อ Google Drive (${item.fileSizeMB.toFixed(1)} MB)...`
                  : 'กำลังโหลดไฟล์...'}
              </p>
            )}
            {item.driveFileId && (
              <a
                href={`https://drive.google.com/file/d/${item.driveFileId}/view`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="mt-1 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-zinc-100 text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                เปิดเล่นผ่าน Google Drive ทันที
              </a>
            )}
          </div>
        ) : ytId ? (
          <div
            className={
              isYouTubeShorts
                ? 'relative z-10 h-[76vh] max-h-[780px] aspect-[9/16] max-w-full rounded-2xl overflow-hidden border border-white/15 shadow-2xl bg-black'
                : 'relative z-10 w-full max-w-4xl aspect-video rounded-2xl overflow-hidden border border-white/15 shadow-2xl bg-black'
            }
          >
            <iframe
              src={`https://www.youtube.com/embed/${ytId}?autoplay=1`}
              title={item.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="w-full h-full"
            />
          </div>
        ) : activeSlide ? (
          /* Multi-Media / Extracted Social Media Viewer */
          <div
            className="relative z-10 flex flex-col items-center justify-center w-full max-w-5xl gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            {slideLoadingDrive ? (
              <div className="flex flex-col items-center gap-2.5 text-zinc-300 py-14">
                <Loader2 className="w-7 h-7 animate-spin text-white" />
                <p className="text-[13px]">กำลังโหลดสไลด์จาก Google Drive...</p>
              </div>
            ) : activeSlide.kind === 'image' && activeSlideImageSrc && !slideImgError ? (
              <img
                data-zoom-image="true"
                src={activeSlideImageSrc}
                alt={activeSlide.title || item.title}
                draggable={false}
                onError={() => {
                  if (!slideImgUseProxy && shouldProxyMediaUrl(activeSlide.url)) {
                    setSlideImgUseProxy(true);
                  } else {
                    setSlideImgError(true);
                  }
                }}
                style={{
                  transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                  transformOrigin: 'center center',
                  willChange: 'transform',
                  transition:
                    isPanning || isWheeling
                      ? 'none'
                      : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
                className="max-w-full max-h-[66vh] object-contain rounded-xl shadow-2xl select-none"
              />
            ) : activeSlide.kind === 'video' && activeSlideProxySrc && !slideVideoError ? (
              <>
                <div
                  className="relative inline-flex items-center justify-center max-w-full"
                  onTouchEnd={handleVideoTouchEnd}
                >
                  <video
                    ref={videoRef}
                    key={activeSlideProxySrc}
                    src={activeSlideProxySrc}
                    controls
                    autoPlay
                    playsInline
                    preload="auto"
                    crossOrigin={slideResolvedUrl && !slideResolvedUrl.startsWith('blob:') ? 'anonymous' : undefined}
                    poster={
                      activeSlide.thumb
                        ? shouldProxyMediaUrl(activeSlide.thumb)
                          ? buildMediaProxyUrl(activeSlide.thumb, { referer: refererUrl })
                          : activeSlide.thumb
                        : undefined
                    }
                    onError={() => setSlideVideoError(true)}
                    className="max-w-full max-h-[66vh] rounded-2xl border border-white/15 shadow-2xl bg-black"
                  />
                  {videoFeedback && (
                    <div
                      key={videoFeedback.id}
                      className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-20 px-4 py-2.5 rounded-2xl bg-black/75 border border-white/20 text-white text-[13px] font-semibold backdrop-blur-md shadow-2xl flex items-center gap-1.5 tabular-nums ${
                        videoFeedback.kind === 'seek-back'
                          ? 'left-6 sm:left-10'
                          : videoFeedback.kind === 'seek-forward'
                          ? 'right-6 sm:right-10'
                          : 'left-1/2 -translate-x-1/2'
                      }`}
                    >
                      {videoFeedback.kind === 'seek-back' && (
                        <>
                          <RotateCcw className="w-4 h-4" /> -{videoFeedback.seconds} วิ
                        </>
                      )}
                      {videoFeedback.kind === 'seek-forward' && (
                        <>
                          +{videoFeedback.seconds} วิ <RotateCw className="w-4 h-4" />
                        </>
                      )}
                      {videoFeedback.kind === 'play' && <Play className="w-5 h-5 fill-white" />}
                      {videoFeedback.kind === 'pause' && <Pause className="w-5 h-5 fill-white" />}
                    </div>
                  )}
                </div>
                <p className="hidden sm:block text-[11px] text-zinc-400 text-center px-3">
                  ← / → กรอ ±10 วิ • Space เล่น/หยุด • Shift + ←/→ เปลี่ยนรายการ
                  {!slideResolvedUrl && !activeSlide.driveFileId
                    ? ' • กด "เก็บลง Drive" ด้านบนเพื่อเก็บสำเนาถาวร'
                    : ''}
                </p>
                <p className="sm:hidden text-[10.5px] text-zinc-400 text-center px-3">
                  แตะสองครั้งซ้าย/ขวาเพื่อกรอ ±10 วิ
                </p>
              </>
            ) : activeSlide.kind === 'audio' && activeSlideProxySrc ? (
              <AudioWaveformPlayer
                src={activeSlideProxySrc}
                title={activeSlide.title || item.title}
                subtitle={activeSlide.fileSizeMB ? `${activeSlide.fileSizeMB.toFixed(2)} MB` : undefined}
                fileSizeMB={activeSlide.fileSizeMB}
              />
            ) : (
              <div className="w-full max-w-md bg-[#121318] border border-white/15 rounded-2xl p-7 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-white/10 text-zinc-200 flex items-center justify-center mx-auto">
                  {activeSlide.kind === 'video' ? (
                    <Film className="w-6 h-6" />
                  ) : activeSlide.kind === 'image' ? (
                    <ImageIcon className="w-6 h-6" />
                  ) : (
                    <FileText className="w-6 h-6" />
                  )}
                </div>
                <p className="text-[13px] text-zinc-300">
                  {activeSlide.driveFileId
                    ? 'ไฟล์ถูกเก็บไว้ใน Google Drive แล้ว (หากเพิ่งอัปโหลด Google Drive อาจกำลังประมวลผลหน้า /view อยู่) สามารถกดดาวน์โหลดลงเครื่องได้ทันทีครับ'
                    : slideVideoError
                    ? 'ลิงก์วิดีโอต้นทางหมดอายุหรือติดการป้องกัน สามารถกดดึงใหม่หรือเปิดโพสต์ต้นฉบับได้'
                    : 'พร้อมดาวน์โหลดหรือเปิดดูจากโพสต์ต้นฉบับ'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {item.url && (
                    <button
                      type="button"
                      onClick={() => void handleExtractLiveMedia()}
                      disabled={extractingLive}
                      className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-zinc-100 text-[12.5px] font-medium inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${extractingLive ? 'animate-spin' : ''}`} />
                      ดึงสื่อใหม่
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="px-4 py-2 rounded-xl bg-white text-zinc-950 text-[12.5px] font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    ดาวน์โหลดไฟล์นี้
                  </button>
                </div>
              </div>
            )}

            {/* Multi-Slide Filmstrip */}
            {activeMediaItems.length > 1 && (
              <div
                data-viewer-ui="true"
                className="relative z-20 flex items-center gap-1.5 px-2.5 py-2 rounded-2xl bg-[#111217]/90 border border-white/15 max-w-full overflow-x-auto"
              >
                {activeMediaItems.map((m, idx) => {
                  const isCurrent = idx === safeSlideIndex;
                  const thumbSrc = m.thumb || (m.kind === 'image' ? m.url : undefined);
                  return (
                    <button
                      key={`${m.driveFileId || m.localMediaId || m.url || 'slide'}-${idx}`}
                      type="button"
                      onClick={() => setSlideIndex(idx)}
                      className={`relative w-12 h-12 rounded-lg overflow-hidden shrink-0 border transition-all ${
                        isCurrent
                          ? 'border-white ring-2 ring-white/40 scale-105'
                          : 'border-white/15 opacity-65 hover:opacity-100'
                      }`}
                    >
                      {thumbSrc ? (
                        <SmartThumb
                          src={thumbSrc}
                          referer={refererUrl}
                          alt=""
                          className="w-full h-full object-cover"
                          fallback={
                            <div className="w-full h-full bg-white/10 flex items-center justify-center text-zinc-300">
                              {m.kind === 'video' ? (
                                <Film className="w-4 h-4" />
                              ) : m.kind === 'audio' ? (
                                <Music className="w-4 h-4" />
                              ) : (
                                <ImageIcon className="w-4 h-4" />
                              )}
                            </div>
                          }
                        />
                      ) : (
                        <div className="w-full h-full bg-white/10 flex items-center justify-center text-zinc-300">
                          {m.kind === 'video' ? (
                            <Film className="w-4 h-4" />
                          ) : m.kind === 'audio' ? (
                            <Music className="w-4 h-4" />
                          ) : (
                            <FileText className="w-4 h-4" />
                          )}
                        </div>
                      )}
                      {m.kind === 'video' && (
                        <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/80 text-[8.5px] font-bold text-white">
                          MP4
                        </span>
                      )}
                      {m.kind === 'audio' && (
                        <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/80 text-[8.5px] font-bold text-white">
                          MP3
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Post Caption & Source Bar */}
            {(item.subtitle || item.content || extractNotice || (item.url && /^https?:\/\//i.test(item.url))) && (
              <div
                data-viewer-ui="true"
                className="relative z-20 w-full max-w-2xl rounded-2xl bg-[#111217]/90 border border-white/10 px-3.5 py-2.5 sm:px-4 sm:py-3 text-left select-text space-y-2"
              >
                {item.subtitle && (
                  <p className="text-[12px] sm:text-[12.5px] text-zinc-200 whitespace-pre-wrap leading-relaxed max-h-20 sm:max-h-24 overflow-y-auto">
                    {item.subtitle}
                  </p>
                )}
                {extractNotice && (
                  <p className="text-[11.5px] text-amber-300">{extractNotice}</p>
                )}
                {item.url && /^https?:\/\//i.test(item.url) && (
                  <div
                    className={`flex items-center gap-2 ${
                      item.subtitle || extractNotice ? 'pt-2 border-t border-white/10' : ''
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={item.url}
                      className="text-[11.5px] text-zinc-400 hover:text-zinc-200 truncate flex-1 min-w-0 select-all"
                    >
                      {item.url}
                    </a>
                    <button
                      type="button"
                      onClick={() => onCopy(item.url!)}
                      className="shrink-0 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <Copy className="w-3 h-3" />
                      คัดลอก
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : item.type === 'image' && mediaUrl && isHostedLocalOrCloudFile ? (
          <>
            <img
              data-zoom-image="true"
              src={mediaUrl}
              alt={item.title}
              draggable={false}
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                transformOrigin: 'center center',
                willChange: 'transform',
                transition:
                  isPanning || isWheeling
                    ? 'none'
                    : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className="relative z-10 max-w-full max-h-[82vh] object-contain rounded-xl shadow-2xl select-none"
            />
            <div className="hidden sm:block pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full bg-black/70 border border-white/15 text-[11.5px] text-zinc-300 backdrop-blur-md">
              {zoom > 1
                ? 'ลากเมาส์เพื่อเลื่อนดู • หมุนลูกกลิ้งเพื่อซูม • ดับเบิลคลิกเพื่อรีเซ็ต'
                : 'หมุนลูกกลิ้งหรือดับเบิลคลิกที่รูปเพื่อซูมดูรายละเอียด'}
            </div>
          </>
        ) : item.type === 'video' && mediaUrl && !videoError && isHostedLocalOrCloudFile ? (
          <div className="relative z-10 flex flex-col items-center gap-2.5 max-w-full" onClick={(e) => e.stopPropagation()}>
            <div
              className="relative inline-flex items-center justify-center max-w-full"
              onTouchEnd={handleVideoTouchEnd}
            >
              <video
                ref={videoRef}
                key={mediaUrl}
                src={mediaUrl}
                controls
                autoPlay
                playsInline
                preload="auto"
                poster={item.thumbnail}
                onError={() => setVideoError(true)}
                className="max-w-full max-h-[78vh] rounded-2xl border border-white/15 shadow-2xl bg-black"
              />
              {videoFeedback && (
                <div
                  key={videoFeedback.id}
                  className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-20 px-4 py-2.5 rounded-2xl bg-black/75 border border-white/20 text-white text-[13px] font-semibold backdrop-blur-md shadow-2xl flex items-center gap-1.5 tabular-nums ${
                    videoFeedback.kind === 'seek-back'
                      ? 'left-6 sm:left-10'
                      : videoFeedback.kind === 'seek-forward'
                      ? 'right-6 sm:right-10'
                      : 'left-1/2 -translate-x-1/2'
                  }`}
                >
                  {videoFeedback.kind === 'seek-back' && (
                    <>
                      <RotateCcw className="w-4 h-4" /> -{videoFeedback.seconds} วิ
                    </>
                  )}
                  {videoFeedback.kind === 'seek-forward' && (
                    <>
                      +{videoFeedback.seconds} วิ <RotateCw className="w-4 h-4" />
                    </>
                  )}
                  {videoFeedback.kind === 'play' && <Play className="w-5 h-5 fill-white" />}
                  {videoFeedback.kind === 'pause' && <Pause className="w-5 h-5 fill-white" />}
                </div>
              )}
            </div>
            <p className="hidden sm:block text-[11px] text-zinc-400 text-center px-3">
              ← / → กรอ ±10 วิ • Space เล่น/หยุด • Shift + ←/→ เปลี่ยนรายการ
            </p>
            <p className="sm:hidden text-[10.5px] text-zinc-400 text-center px-3">
              แตะสองครั้งซ้าย/ขวาเพื่อกรอ ±10 วิ
            </p>
          </div>
        ) : isAudio && mediaUrl && isHostedLocalOrCloudFile ? (
          <AudioWaveformPlayer
            src={mediaUrl}
            title={item.title}
            subtitle={item.subtitle}
            itemId={item.id}
            fileSizeMB={item.fileSizeMB}
            initialDuration={item.duration}
            markers={item.audioMarkers}
            onChangeMarkers={
              onUpdateItem && !previewFile
                ? (nextMarkers) => onUpdateItem({ ...item, audioMarkers: nextMarkers })
                : undefined
            }
            onOpenAi={onOpenAiSettings && !previewFile ? () => setAiModalOpen(true) : undefined}
          />
        ) : item.type === 'file' && isPdf && mediaUrl ? (
          <div
            data-viewer-ui="true"
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-5xl h-[82vh] flex flex-col gap-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#121318]/90 border border-white/10 text-[12px] text-zinc-300">
              <span className="truncate">พรีวิว PDF (หากบนมือถือไม่แสดงผล ให้กดเปิดในแท็บใหม่)</span>
              <div className="flex items-center gap-2 shrink-0">
                {directDriveViewUrl && (
                  <a
                    href={directDriveViewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 font-medium text-[11.5px] inline-flex items-center gap-1 border border-white/15"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    เปิดใน Google Drive
                  </a>
                )}
                <a
                  href={mediaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 px-3 py-1 rounded-lg bg-white text-zinc-950 font-semibold text-[11.5px] inline-flex items-center gap-1 hover:bg-zinc-200"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  เปิดแท็บใหม่
                </a>
              </div>
            </div>
            <iframe
              src={mediaUrl}
              title={item.title}
              className="w-full flex-1 rounded-2xl border border-white/15 bg-white"
            />
          </div>
        ) : isDocx && mediaUrl && !docxError ? (
          <div
            data-viewer-ui="true"
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-5xl h-[82vh] flex flex-col gap-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#121318]/90 border border-white/10 text-[12px] text-zinc-300">
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-1.5 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/30 text-sky-300 text-[10.5px] font-bold tracking-wide shrink-0">
                  {officeExtBadge}
                </span>
                <span className="truncate text-zinc-200 font-medium">
                  {item.fileName || item.title}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {directDriveViewUrl && (
                  <a
                    href={directDriveViewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 font-medium text-[11.5px] inline-flex items-center gap-1 border border-white/15"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    เปิดใน Google Drive
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleDownload}
                  className="shrink-0 px-3 py-1 rounded-lg bg-white text-zinc-950 font-semibold text-[11.5px] inline-flex items-center gap-1 hover:bg-zinc-200"
                >
                  <Download className="w-3.5 h-3.5" />
                  ดาวน์โหลดไฟล์
                </button>
              </div>
            </div>
            <div className="relative w-full flex-1 overflow-auto rounded-2xl border border-white/15 bg-zinc-200 p-2 sm:p-4 select-text">
              {docxLoading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-100/90 text-zinc-700 z-10">
                  <Loader2 className="w-6 h-6 animate-spin" />
                  <span className="text-[13px] font-medium">กำลังเปิดเอกสาร Word...</span>
                </div>
              )}
              <div ref={docxContainerRef} className="w-fit min-w-full mx-auto min-h-full" />
            </div>
          </div>
        ) : isOfficeDoc ? (
          <div
            data-viewer-ui="true"
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-md bg-[#121318] border border-white/15 rounded-2xl p-8 text-center space-y-4"
          >
            <div className="w-14 h-14 rounded-2xl bg-sky-500/15 border border-sky-400/30 text-sky-300 flex items-center justify-center mx-auto font-bold text-[12px]">
              {officeExtBadge}
            </div>
            <div>
              <h4 className="text-base font-bold text-white break-all">{item.fileName || item.title}</h4>
              <p className="text-[12.5px] text-zinc-400 mt-1">
                {docxError
                  ? 'ไม่สามารถแสดงตัวอย่างไฟล์เอกสารนี้ในแอปได้ สามารถเปิดดูใน Google Drive หรือดาวน์โหลดได้เลย'
                  : 'เอกสาร Office พร้อมเปิดดูใน Google Drive หรือดาวน์โหลดลงเครื่อง'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {directDriveViewUrl && (
                <a
                  href={directDriveViewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-5 py-2.5 rounded-xl bg-white text-zinc-950 font-semibold text-[13px] hover:bg-zinc-200 inline-flex items-center gap-2"
                >
                  <ExternalLink className="w-4 h-4" />
                  เปิดใน Google Drive
                </a>
              )}
              {mediaUrl && (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-zinc-100 font-semibold text-[13px] inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  ดาวน์โหลดไฟล์
                </button>
              )}
            </div>
          </div>
        ) : isShortcut && shortcutExtractedUrl ? (
          <div
            data-viewer-ui="true"
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-lg bg-[#121318] border border-white/15 rounded-2xl p-6 sm:p-7 shadow-2xl space-y-4 select-text"
          >
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-300 flex items-center justify-center shrink-0">
                <Link2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[10.5px] font-semibold">
                  ช็อตคัตเว็บ (.lnk)
                </span>
                <h4 className="text-[15.5px] font-bold text-white break-words leading-snug">
                  {item.title}
                </h4>
                <p className="text-[12px] text-zinc-400 break-all">
                  {shortcutExtractedUrl}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href={shortcutExtractedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl bg-white text-zinc-950 font-semibold text-[12.5px] hover:bg-zinc-200 inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-4 h-4" />
                เปิดลิงก์เลย
              </a>
              <button
                type="button"
                onClick={() => onCopy(shortcutExtractedUrl, 'คัดลอกลิงก์แล้ว')}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-zinc-100 font-medium text-[12.5px] inline-flex items-center gap-1.5"
              >
                <Copy className="w-4 h-4" />
                คัดลอกลิงก์
              </button>
            </div>
          </div>
        ) : isTextPreviewable && textPreviewContent !== null ? (
          <div
            data-viewer-ui="true"
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-4xl max-h-[82vh] bg-[#121318] border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden select-text"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-white/10 bg-black/35">
              <div className="flex items-center gap-2 min-w-0">
                {isMarkdown && (
                  <span className="px-1.5 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/30 text-sky-300 text-[10.5px] font-bold tracking-wide shrink-0">
                    MD
                  </span>
                )}
                <span className="text-[12.5px] font-medium text-zinc-200 truncate">
                  {item.fileName || item.title}
                  {textPreviewTruncated ? ' (แสดง 200 KB แรก)' : ''}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isMarkdown && (
                  <div className="inline-flex items-center rounded-xl bg-white/[0.06] border border-white/10 p-0.5 text-[11.5px]">
                    <button
                      type="button"
                      onClick={() => setMarkdownViewMode('preview')}
                      className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                        markdownViewMode === 'preview'
                          ? 'bg-white text-zinc-950 font-semibold'
                          : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => setMarkdownViewMode('raw')}
                      className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                        markdownViewMode === 'raw'
                          ? 'bg-white text-zinc-950 font-semibold'
                          : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      Raw
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onCopy(textPreviewContent, 'คัดลอกเนื้อหาไฟล์แล้ว')}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 text-[11.5px] font-medium inline-flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  คัดลอกข้อความ
                </button>
              </div>
            </div>
            {isMarkdown && markdownViewMode === 'preview' ? (
              <div className="flex-1 overflow-auto p-5 sm:p-7">
                <MarkdownPreview content={textPreviewContent} onCopy={onCopy} />
              </div>
            ) : (
              <pre className="flex-1 overflow-auto p-4 sm:p-5 text-[12.5px] sm:text-[13px] text-zinc-200 font-mono whitespace-pre-wrap break-words leading-relaxed">
                {textPreviewContent}
              </pre>
            )}
          </div>
        ) : item.type === 'note' ? (
          <div className="w-full max-w-2xl bg-[#121318] border border-white/15 rounded-2xl p-6 shadow-2xl space-y-3 select-text">
            <h4 className="text-lg font-bold text-white">{item.title}</h4>
            <p className="text-[14px] text-zinc-200 whitespace-pre-wrap leading-relaxed">
              {item.content || item.subtitle || 'ไม่มีเนื้อหา'}
            </p>
            {item.tags && item.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-2">
                {item.tags.map((tag) => (
                  <span
                    key={tag}
                    className="px-2.5 py-0.5 rounded-full bg-white/10 text-zinc-300 text-[11.5px]"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : isExternalWebItem ? (() => {
          const formEmbedUrl = getGoogleFormEmbedUrl(item.url);
          if (formEmbedUrl && item.url) {
            return (
              <div
                data-viewer-ui="true"
                onClick={(e) => e.stopPropagation()}
                className="relative z-10 w-full max-w-5xl h-[82vh] flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#121318]/90 border border-white/10 text-[12px] text-zinc-300">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-400/30 text-violet-300 text-[10.5px] font-bold tracking-wide shrink-0">
                      Google Forms
                    </span>
                    <span className="truncate text-zinc-200 font-medium">
                      {item.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onCopy(item.url!, 'คัดลอกลิงก์แล้ว')}
                      className="shrink-0 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 font-medium text-[11.5px] inline-flex items-center gap-1 border border-white/15"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      คัดลอกลิงก์
                    </button>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 px-3 py-1 rounded-lg bg-white text-zinc-950 font-semibold text-[11.5px] inline-flex items-center gap-1 hover:bg-zinc-200"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      เปิดใน Google Forms
                    </a>
                  </div>
                </div>
                <iframe
                  src={formEmbedUrl}
                  title={item.title}
                  className="w-full flex-1 rounded-2xl border border-white/15 bg-white"
                />
              </div>
            );
          }
          const sheetId = extractGoogleSheetId(item.url);
          if (sheetId && item.url) {
            const rows = sheetData?.rows || [];
            const headerRow = rows[0] || [];
            const bodyRows = rows.slice(1);
            const colCount = Math.max(
              headerRow.length,
              ...bodyRows.map((r) => r.length),
              0
            );
            return (
              <div
                data-viewer-ui="true"
                onClick={(e) => e.stopPropagation()}
                className="relative z-10 w-full max-w-6xl h-[82vh] flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#121318]/90 border border-white/10 text-[12px] text-zinc-300">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10.5px] font-bold tracking-wide shrink-0">
                      Google Sheets
                    </span>
                    <span className="truncate text-zinc-200 font-medium">
                      {sheetData?.spreadsheetTitle || item.title}
                    </span>
                    {sheetData && (
                      <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-white/[0.07] text-zinc-400 text-[10.5px] shrink-0 tabular-nums">
                        {bodyRows.length} แถว
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={sheetLoading}
                      onClick={() => setSheetRefreshTick((t) => t + 1)}
                      className="shrink-0 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 font-medium text-[11.5px] inline-flex items-center gap-1 border border-white/15 disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${sheetLoading ? 'animate-spin' : ''}`} />
                      <span className="hidden sm:inline">รีเฟรช</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onCopy(item.url!, 'คัดลอกลิงก์แล้ว')}
                      className="shrink-0 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 font-medium text-[11.5px] inline-flex items-center gap-1 border border-white/15"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">คัดลอกลิงก์</span>
                    </button>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 px-3 py-1 rounded-lg bg-white text-zinc-950 font-semibold text-[11.5px] inline-flex items-center gap-1 hover:bg-zinc-200"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      เปิดใน Google Sheets
                    </a>
                  </div>
                </div>

                {sheetData && sheetData.tabs.length > 1 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {sheetData.tabs.map((tab) => {
                      const isActive = tab.title === sheetData.activeTabTitle;
                      return (
                        <button
                          key={tab.sheetId}
                          type="button"
                          onClick={() => setSheetActiveTab(tab.title)}
                          className={`shrink-0 px-3 py-1.5 rounded-xl text-[11.5px] font-medium border transition-colors ${
                            isActive
                              ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                              : 'bg-[#121318]/90 border-white/10 text-zinc-400 hover:text-zinc-200 hover:bg-white/10'
                          }`}
                        >
                          {tab.title}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="relative w-full flex-1 overflow-auto rounded-2xl border border-white/15 bg-[#0F1115] select-text">
                  {sheetLoading ? (
                    <div className="h-full flex flex-col items-center justify-center gap-3 text-zinc-300 p-6">
                      <Loader2 className="w-7 h-7 animate-spin text-emerald-400" />
                      <span className="text-[13px]">กำลังโหลดตารางจาก Google Sheets...</span>
                    </div>
                  ) : sheetError ? (
                    <div className="h-full flex items-center justify-center p-6">
                      <div className="max-w-md w-full bg-[#16181F] border border-white/10 rounded-2xl p-6 text-center space-y-4">
                        <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 flex items-center justify-center mx-auto">
                          <FileText className="w-6 h-6" />
                        </div>
                        <div className="space-y-1.5">
                          <h4 className="text-[15px] font-bold text-white">
                            {sheetError.code === 'SCOPE_INSUFFICIENT' ||
                            sheetError.code === 'AUTH_REQUIRED' ||
                            sheetError.code === 'NOT_FOUND'
                              ? 'ต้องเชื่อมต่อ Google ใหม่เพื่อเปิดสิทธิ์อ่าน Sheets'
                              : sheetError.code === 'API_DISABLED'
                              ? 'ยังไม่ได้เปิดใช้งาน Google Sheets API'
                              : 'ไม่สามารถโหลดตารางได้'}
                          </h4>
                          <p className="text-[12.5px] text-zinc-400 leading-relaxed">
                            {sheetError.code === 'NOT_FOUND'
                              ? 'โทเคนเดิมของ Pinora มีสิทธิ์เฉพาะไฟล์ที่แอปสร้างเอง (drive.file) จึงมองไม่เห็นไฟล์ Sheets นี้ กดปุ่มด้านล่างเพื่อเชื่อมต่อ Google ใหม่ 1 ครั้งและอนุมัติสิทธิ์อ่าน Google Sheets'
                              : sheetError.message}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                          {(sheetError.code === 'SCOPE_INSUFFICIENT' ||
                            sheetError.code === 'AUTH_REQUIRED' ||
                            sheetError.code === 'NOT_FOUND' ||
                            sheetError.code === 'FORBIDDEN') &&
                            onReconnectGoogle && (
                              <button
                                type="button"
                                onClick={() => onReconnectGoogle()}
                                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-[12.5px] inline-flex items-center gap-1.5"
                              >
                                <RefreshCw className="w-4 h-4" />
                                เชื่อมต่อ Google ใหม่เพื่อเปิดสิทธิ์อ่าน Sheets
                              </button>
                            )}
                          {sheetError.code === 'API_DISABLED' && sheetError.activationUrl && (
                            <a
                              href={sheetError.activationUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-[12.5px] inline-flex items-center gap-1.5"
                            >
                              <ExternalLink className="w-4 h-4" />
                              เปิดใช้งาน Google Sheets API
                            </a>
                          )}
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-zinc-100 font-medium text-[12.5px] inline-flex items-center gap-1.5"
                          >
                            <ExternalLink className="w-4 h-4" />
                            เปิดใน Google Sheets
                          </a>
                        </div>
                      </div>
                    </div>
                  ) : rows.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center gap-2 text-zinc-400 p-6">
                      <span className="text-[13.5px]">ยังไม่มีข้อมูลในแท็บนี้</span>
                    </div>
                  ) : (
                    <table className="w-full border-collapse text-left text-[12.5px] text-zinc-200">
                      <thead className="sticky top-0 z-10 bg-[#1A1D26] border-b border-white/15">
                        <tr>
                          <th className="px-2.5 py-2 text-center text-[11px] font-semibold text-zinc-500 border-r border-white/10 w-10">
                            #
                          </th>
                          {Array.from({ length: colCount }).map((_, ci) => (
                            <th
                              key={ci}
                              className="px-3 py-2 font-semibold text-zinc-100 border-r border-white/10 whitespace-nowrap max-w-[260px] truncate"
                              title={headerRow[ci] || ''}
                            >
                              {headerRow[ci] || ''}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {bodyRows.map((row, ri) => (
                          <tr
                            key={ri}
                            className={`border-b border-white/[0.06] ${
                              ri % 2 === 1 ? 'bg-white/[0.02]' : ''
                            } hover:bg-emerald-500/[0.06] transition-colors`}
                          >
                            <td className="px-2.5 py-2 text-center text-[11px] text-zinc-500 border-r border-white/[0.07] tabular-nums">
                              {ri + 1}
                            </td>
                            {Array.from({ length: colCount }).map((_, ci) => (
                              <td
                                key={ci}
                                className="px-3 py-2 align-top border-r border-white/[0.07] max-w-[280px] break-words leading-snug"
                              >
                                {row[ci] ?? ''}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            );
          }
          const formEditId = extractGoogleFormEditId(item.url);
          if (formEditId) {
            return (
              <GoogleWorkspaceViewer
                kind="form"
                resourceId={formEditId}
                item={item}
                userId={userId}
                onCopy={onCopy}
                onReconnectGoogle={onReconnectGoogle}
              />
            );
          }
          const docId = extractGoogleDocId(item.url);
          if (docId) {
            return (
              <GoogleWorkspaceViewer
                kind="doc"
                resourceId={docId}
                item={item}
                userId={userId}
                onCopy={onCopy}
                onReconnectGoogle={onReconnectGoogle}
              />
            );
          }
          const slidesId = extractGoogleSlidesId(item.url);
          if (slidesId) {
            return (
              <GoogleWorkspaceViewer
                kind="slides"
                resourceId={slidesId}
                item={item}
                userId={userId}
                onCopy={onCopy}
                onReconnectGoogle={onReconnectGoogle}
              />
            );
          }
          const isWebAppLink = Boolean(item.url && isNonMediaWebAppUrl(item.url));
          const webAppInfo = isWebAppLink && item.url ? getWebAppDisplayInfo(item.url) : null;
          return (
          /* Rich Link / Social Post Card (fixes broken video/file screen for saved links!) */
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-xl bg-[#121318] border border-white/15 rounded-2xl overflow-hidden shadow-2xl select-text"
          >
            {item.thumbnail && !isWebAppLink && (
              <div className="w-full max-h-[42vh] bg-zinc-950 overflow-hidden flex items-center justify-center border-b border-white/10">
                <SmartThumb
                  src={item.thumbnail}
                  referer={refererUrl}
                  alt={item.title}
                  className="w-full max-h-[42vh] object-contain"
                />
              </div>
            )}
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-zinc-200 text-[11px] font-semibold">
                  {webAppInfo?.siteName || platformName || 'ลิงก์เว็บ'}
                </span>
                <span className="text-[11.5px] text-zinc-500">{item.createdAt}</span>
              </div>
              <div>
                <h4 className="text-[16px] font-bold text-white leading-snug break-words">
                  {item.title}
                </h4>
                {(item.subtitle || item.content) && (
                  <p className="text-[13px] text-zinc-300 mt-2 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                    {item.subtitle || item.content}
                  </p>
                )}
                {isWebAppLink && item.url && (
                  <p className="text-[12px] text-zinc-400 mt-2 break-all">
                    {item.url}
                  </p>
                )}
              </div>
              {item.tags && item.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {item.tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2.5 py-0.5 rounded-full bg-white/10 text-zinc-300 text-[11px]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
              {!isWebAppLink && extractNotice && (
                <p className="text-[12px] text-amber-300 bg-amber-500/10 border border-amber-400/20 rounded-xl px-3 py-2">
                  {extractNotice}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {item.url && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-5 py-2.5 rounded-xl bg-white text-zinc-950 font-semibold text-[13px] hover:bg-zinc-200 inline-flex items-center gap-2"
                  >
                    <ExternalLink className="w-4 h-4" />
                    {webAppInfo ? `เปิดใน ${webAppInfo.siteName}` : 'เปิดโพสต์ต้นฉบับ'}
                  </a>
                )}
                {isWebAppLink && item.url ? (
                  <button
                    type="button"
                    onClick={() => onCopy(item.url!, 'คัดลอกลิงก์แล้ว')}
                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-zinc-100 font-medium text-[13px] inline-flex items-center gap-2"
                  >
                    <Copy className="w-4 h-4" />
                    คัดลอกลิงก์
                  </button>
                ) : (
                  item.url && (
                    <button
                      type="button"
                      disabled={extractingLive}
                      onClick={() => void handleExtractLiveMedia()}
                      className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-zinc-100 font-medium text-[13px] inline-flex items-center gap-2 disabled:opacity-60"
                    >
                      {extractingLive ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Layers className="w-4 h-4" />
                      )}
                      {extractingLive ? 'กำลังดึงรูป/วิดีโอ...' : 'ดึงรูป / วิดีโอจากโพสต์นี้'}
                    </button>
                  )
                )}
              </div>
            </div>
          </div>
          );
        })() : (
          <div className="w-full max-w-md bg-[#121318] border border-white/15 rounded-2xl p-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-white/10 text-zinc-200 flex items-center justify-center mx-auto">
              {item.type === 'video' ? <Film className="w-7 h-7" /> : <FileText className="w-7 h-7" />}
            </div>
            <div>
              <h4 className="text-base font-bold text-white break-all">{item.title}</h4>
              <p className="text-[12.5px] text-zinc-400 mt-1">
                {videoError
                  ? 'เบราว์เซอร์ไม่รองรับรูปแบบไฟล์วิดีโอนี้โดยตรง สามารถกดดาวน์โหลดเพื่อเปิดเล่นได้ทันที'
                  : driveFallbackUrl
                  ? 'ไฟล์นี้อยู่ใน Google Drive ของคุณ (กดปุ่มด้านล่างเพื่อเปิดดู หรือกดเชื่อมต่อ Google Drive ใหม่เพื่อเล่นในแอป)'
                  : mediaUrl
                  ? 'ไฟล์พร้อมดาวน์โหลดหรือเปิดดูภายนอก'
                  : 'ไม่พบไฟล์ต้นฉบับในเครื่องนี้ (ไฟล์นี้ยังไม่ได้ซิงค์ขึ้น Google Drive)'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {(driveFallbackUrl || directDriveViewUrl) && (
                <a
                  href={driveFallbackUrl || directDriveViewUrl || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-5 py-2.5 rounded-xl bg-white text-zinc-950 font-semibold text-[13px] hover:bg-zinc-200 inline-flex items-center gap-2"
                >
                  <ExternalLink className="w-4 h-4" />
                  เปิดดูใน Google Drive
                </a>
              )}
              {mediaUrl && (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="px-5 py-2.5 rounded-xl bg-white text-zinc-950 font-semibold text-[13px] hover:bg-zinc-200 inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  ดาวน์โหลดไฟล์
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {aiModalOpen && aiMediaKind && onOpenAiSettings && (
        <AiAssistantModal
          open={aiModalOpen}
          item={item}
          mediaKind={aiMediaKind}
          mediaUrl={aiTargetUrl}
          youtubeUrl={ytId ? `https://www.youtube.com/watch?v=${ytId}` : null}
          webUrl={isExternalWebItem ? item.url : null}
          textContent={textPreviewContent}
          onClose={() => setAiModalOpen(false)}
          onCopy={onCopy}
          onOpenSettings={onOpenAiSettings}
          onSaveMarkdownResult={onSaveAiMarkdown}
        />
      )}
    </div>
  );
}
