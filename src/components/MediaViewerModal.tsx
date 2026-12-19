import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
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
} from 'lucide-react';
import type { SavedItem } from '../types/pinora';
import { extractYouTubeId, resolvePlayableMediaUrl } from '../services/mediaService';

interface MediaViewerModalProps {
  item: SavedItem | null;
  userId?: string | null;
  previewFile?: File | null;
  onClose: () => void;
  onCopy: (text: string) => void;
  onEdit?: (item: SavedItem) => void;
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
  onClose,
  onCopy,
  onEdit,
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
  const [ambientEnabled, setAmbientEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem(AMBIENT_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  });
  const [ambientCanvasActive, setAmbientCanvasActive] = useState(false);

  // Smooth zoom & pan state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [isWheeling, setIsWheeling] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ambientCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const wheelTimerRef = useRef<number | null>(null);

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

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const applyZoom = (nextZoom: number, focalClientX?: number, focalClientY?: number) => {
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +nextZoom.toFixed(3)));
    if (clamped <= 1) {
      setZoom(clamped);
      setPan({ x: 0, y: 0 });
      return;
    }

    if (focalClientX !== undefined && focalClientY !== undefined && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = focalClientX - cx;
      const dy = focalClientY - cy;
      const ratio = clamped / zoom;
      setPan((prev) => ({
        x: dx - (dx - prev.x) * ratio,
        y: dy - (dy - prev.y) * ratio,
      }));
    }
    setZoom(clamped);
  };

  useEffect(() => {
    if (!item) {
      setMediaUrl(null);
      setDriveFallbackUrl(null);
      return;
    }

    setZoom(1);
    setPan({ x: 0, y: 0 });
    setIsPanning(false);
    setVideoError(false);
    setAmbientCanvasActive(false);
    setDriveFallbackUrl(null);
    setDownloadProgress(null);

    if (previewFile) {
      const objUrl = URL.createObjectURL(previewFile);
      setMediaUrl(objUrl);
      setLoading(false);
      return () => {
        URL.revokeObjectURL(objUrl);
      };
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
    }).then(({ url, revoke, driveFallbackUrl: fb }) => {
      if (cancelled) {
        revoke?.();
        return;
      }
      revokeFn = revoke;
      setMediaUrl(url);
      setDriveFallbackUrl(fb ?? null);
      setDownloadProgress(null);
      setLoading(false);
    });

    return () => {
      cancelled = true;
      controller.abort();
      revokeFn?.();
    };
    // Depend on stable itemId, userId & previewFile so unrelated parent re-renders NEVER interrupt video playback!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId, userId, previewFile]);

  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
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
      if (e.key === 'ArrowLeft' && onPrevRef.current) onPrevRef.current();
      if (e.key === 'ArrowRight' && onNextRef.current) onNextRef.current();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [itemId, item]);

  // Real-time low-res canvas ambient glow synced to live video frames (~20fps, <0.1ms/frame)
  useEffect(() => {
    if (!ambientEnabled || !item || item.type !== 'video' || !mediaUrl || videoError) {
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
  }, [ambientEnabled, item, mediaUrl, videoError]);

  if (!item) return null;

  const ytId = item.url ? extractYouTubeId(item.url) : null;
  const isPdf =
    item.mimeType === 'application/pdf' ||
    item.fileName?.toLowerCase().endsWith('.pdf') ||
    item.title.toLowerCase().endsWith('.pdf');

  const handleDownload = () => {
    if (!mediaUrl) return;
    const a = document.createElement('a');
    a.href = mediaUrl;
    a.download = item.fileName || item.title;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (item.type !== 'image' || zoom <= 1) return;
    if (e.button !== 0) return;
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
    setPan({
      x: panStartRef.current.panX + dx,
      y: panStartRef.current.panY + dy,
    });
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

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (item.type !== 'image') return;
    e.preventDefault();
    setIsWheeling(true);
    if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = window.setTimeout(() => setIsWheeling(false), 120);

    // Smooth exponential zoom anchored on mouse pointer
    const factor = Math.exp(-e.deltaY * 0.0018);
    applyZoom(zoom * factor, e.clientX, e.clientY);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (item.type !== 'image') return;
    e.stopPropagation();
    if (zoom > 1.05) {
      resetView();
    } else {
      applyZoom(2.2, e.clientX, e.clientY);
    }
  };

  return (
    <div
      data-keep-dark="true"
      className="fixed inset-0 z-[70] flex flex-col bg-black/95 backdrop-blur-xl select-none"
    >
      {/* Top Toolbar */}
      <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-white/10 bg-[#0C0D11]/95">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-white/10 text-zinc-200 flex items-center justify-center shrink-0">
            {item.type === 'image' && <ImageIcon className="w-4 h-4" />}
            {item.type === 'video' && <Film className="w-4 h-4" />}
            {item.type === 'file' && <FileText className="w-4 h-4" />}
            {item.type === 'link' && <Link2 className="w-4 h-4" />}
            {item.type === 'note' && <StickyNote className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-[14px] text-white truncate">{item.title}</h3>
            <p className="text-[11.5px] text-zinc-400 truncate">
              {item.fileSizeMB ? `${item.fileSizeMB.toFixed(2)} MB` : item.subtitle || item.createdAt}
              {item.duration && item.type === 'video' ? ` • ${item.duration}` : ''}
              {item.localOnlyReason ? ` • ${item.localOnlyReason}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {item.type === 'image' && mediaUrl && (
            <div className="flex items-center gap-1 bg-white/10 rounded-xl px-1.5 py-1 border border-white/10 mr-1">
              <button
                type="button"
                aria-label="ซูมออก"
                onClick={() => applyZoom(zoom / 1.25)}
                className="p-1.5 rounded-lg text-zinc-200 hover:bg-white/15"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-[12px] font-medium text-zinc-100 w-12 text-center tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="ซูมเข้า"
                onClick={() => applyZoom(zoom * 1.25)}
                className="p-1.5 rounded-lg text-zinc-200 hover:bg-white/15"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="รีเซ็ตซูม"
                onClick={resetView}
                className="p-1.5 rounded-lg text-zinc-300 hover:bg-white/15"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {(item.type === 'image' || item.type === 'video' || Boolean(item.thumbnail)) && (
            <button
              type="button"
              onClick={toggleAmbient}
              title={ambientEnabled ? 'ปิดแสงบรรยากาศรอบจอ (Ambient Light)' : 'เปิดแสงบรรยากาศรอบจอ (Ambient Light)'}
              className={`px-3 py-1.5 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 border transition-colors ${
                ambientEnabled
                  ? 'bg-amber-400/15 border-amber-300/35 text-amber-200 hover:bg-amber-400/25'
                  : 'bg-white/10 border-transparent text-zinc-400 hover:bg-white/15 hover:text-zinc-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden md:inline">แสงรอบจอ</span>
            </button>
          )}

          {onEdit && !previewFile && (
            <button
              type="button"
              onClick={() => onEdit(item)}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-zinc-100 text-[12px] font-medium inline-flex items-center gap-1.5"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">แก้ไข / ย้าย</span>
            </button>
          )}

          {(item.url || item.content) && (
            <button
              type="button"
              onClick={() => onCopy(item.url || item.content || item.title)}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-zinc-100 text-[12px] font-medium inline-flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">คัดลอก</span>
            </button>
          )}

          {mediaUrl && (item.type === 'image' || item.type === 'video' || item.type === 'file') && (
            <button
              type="button"
              onClick={handleDownload}
              className="px-3 py-1.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[12px] font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">ดาวน์โหลด</span>
            </button>
          )}

          {item.url && /^https?:\/\//i.test(item.url) && (
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-zinc-100 text-[12px] font-medium inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">เปิดแท็บใหม่</span>
            </a>
          )}

          <button
            type="button"
            aria-label="ปิดหน้าต่างดูสื่อ"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white ml-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Viewer Stage */}
      <div
        ref={stageRef}
        className={`relative flex-1 flex items-center justify-center p-4 sm:p-6 ${
          item.type === 'image'
            ? `overflow-hidden touch-none ${
                zoom > 1 ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
              }`
            : 'overflow-auto'
        }`}
        onClick={(e) => {
          if (e.target === e.currentTarget && zoom <= 1) onClose();
        }}
        onWheel={handleWheel}
        onDoubleClick={handleDoubleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {hasPrev && onPrev && (
          <button
            type="button"
            aria-label="รายการก่อนหน้า"
            onClick={(e) => {
              e.stopPropagation();
              onPrev();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed left-3 sm:left-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-black/70 hover:bg-white/20 border border-white/15 text-white flex items-center justify-center shadow-xl transition-all"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}

        {hasNext && onNext && (
          <button
            type="button"
            aria-label="รายการถัดไป"
            onClick={(e) => {
              e.stopPropagation();
              onNext();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed right-3 sm:right-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-black/70 hover:bg-white/20 border border-white/15 text-white flex items-center justify-center shadow-xl transition-all"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}

        {/* Ambient Light Backdrop Layer (Images, Videos, YouTube & Thumbnails) */}
        {ambientEnabled && !loading && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden flex items-center justify-center z-0">
            {item.type === 'image' && mediaUrl && (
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
            {item.type === 'video' && mediaUrl && !videoError && !ytId && (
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
                {!ambientCanvasActive && item.thumbnail && (
                  <img
                    src={item.thumbnail}
                    alt=""
                    aria-hidden="true"
                    className="absolute w-[84%] max-w-[1150px] h-[78%] object-contain scale-125 opacity-65"
                    style={{ filter: 'blur(95px) saturate(2) brightness(1.08)' }}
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
        ) : item.type === 'image' && mediaUrl ? (
          <>
            <img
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
              className="relative z-10 max-w-full max-h-[82vh] object-contain rounded-xl shadow-2xl pointer-events-none select-none"
            />
            <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full bg-black/70 border border-white/15 text-[11.5px] text-zinc-300 backdrop-blur-md">
              {zoom > 1
                ? 'ลากเมาส์เพื่อเลื่อนดู • หมุนลูกกลิ้งเพื่อซูม • ดับเบิลคลิกเพื่อรีเซ็ต'
                : 'หมุนลูกกลิ้งหรือดับเบิลคลิกที่รูปเพื่อซูมดูรายละเอียด'}
            </div>
          </>
        ) : item.type === 'video' && ytId ? (
          <div className="relative z-10 w-full max-w-4xl aspect-video rounded-2xl overflow-hidden border border-white/15 shadow-2xl bg-black">
            <iframe
              src={`https://www.youtube.com/embed/${ytId}?autoplay=1`}
              title={item.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="w-full h-full"
            />
          </div>
        ) : item.type === 'video' && mediaUrl && !videoError ? (
          <video
            ref={videoRef}
            key={mediaUrl}
            src={mediaUrl}
            controls
            autoPlay
            playsInline
            poster={item.thumbnail}
            onError={() => setVideoError(true)}
            className="relative z-10 max-w-full max-h-[82vh] rounded-2xl border border-white/15 shadow-2xl bg-black"
          />
        ) : item.type === 'file' && isPdf && mediaUrl ? (
          <iframe
            src={mediaUrl}
            title={item.title}
            className="w-full max-w-5xl h-[82vh] rounded-2xl border border-white/15 bg-white"
          />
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
        ) : (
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
              {driveFallbackUrl && (
                <a
                  href={driveFallbackUrl}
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
    </div>
  );
}
