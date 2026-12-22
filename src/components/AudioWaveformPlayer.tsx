import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Music,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Loader2,
} from 'lucide-react';

interface AudioWaveformPlayerProps {
  src: string;
  title: string;
  subtitle?: string;
  fileSizeMB?: number;
  initialDuration?: string;
  autoPlay?: boolean;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;
const BAR_COUNT = 68;
const MAX_DECODE_MB = 20;

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function generateFallbackBars(seedText: string, count: number): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash ^= i * 2654435761;
    hash = Math.imul(hash, 1597334677);
    const norm = ((hash >>> 0) % 1000) / 1000;
    const envelope = Math.sin((i / (count - 1)) * Math.PI) * 0.45 + 0.55;
    bars.push(Math.max(0.16, Math.min(0.95, (0.22 + norm * 0.72) * envelope)));
  }
  return bars;
}

export const AudioWaveformPlayer: React.FC<AudioWaveformPlayerProps> = ({
  src,
  title,
  subtitle,
  fileSizeMB,
  initialDuration,
  autoPlay = false,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [audioError, setAudioError] = useState(false);
  const [decodingWave, setDecodingWave] = useState(false);
  const [decodedPeaks, setDecodedPeaks] = useState<number[] | null>(null);
  const [liveLevels, setLiveLevels] = useState<number[] | null>(null);

  const fallbackBars = useMemo(() => generateFallbackBars(title || src, BAR_COUNT), [title, src]);
  const isLargeFile = Boolean(fileSizeMB && fileSizeMB > MAX_DECODE_MB);
  const baseBars = decodedPeaks || fallbackBars;

  // Decode real waveform peaks only for reasonably sized files (<= 20 MB) to keep mobile RAM safe
  useEffect(() => {
    setDecodedPeaks(null);
    setAudioError(false);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);

    if (isLargeFile) return;

    let cancelled = false;
    const controller = new AbortController();

    const extractPeaks = async () => {
      setDecodingWave(true);
      try {
        const res = await fetch(src, { signal: controller.signal });
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        if (cancelled || buf.byteLength > MAX_DECODE_MB * 1024 * 1024) return;
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        try {
          const decoded = await ctx.decodeAudioData(buf.slice(0));
          if (cancelled) return;
          const channel = decoded.getChannelData(0);
          const blockSize = Math.max(1, Math.floor(channel.length / BAR_COUNT));
          const peaks: number[] = [];
          let maxPeak = 0.001;
          for (let i = 0; i < BAR_COUNT; i++) {
            const start = i * blockSize;
            const end = Math.min(channel.length, start + blockSize);
            let sumSq = 0;
            const step = Math.max(1, Math.floor((end - start) / 200));
            let count = 0;
            for (let j = start; j < end; j += step) {
              const v = channel[j];
              sumSq += v * v;
              count += 1;
            }
            const rms = Math.sqrt(sumSq / Math.max(1, count));
            peaks.push(rms);
            if (rms > maxPeak) maxPeak = rms;
          }
          setDecodedPeaks(peaks.map((p) => Math.max(0.12, Math.min(1, p / maxPeak))));
        } finally {
          void ctx.close().catch(() => {});
        }
      } catch {
        // Silently fall back to deterministic waveform bars
      } finally {
        if (!cancelled) setDecodingWave(false);
      }
    };

    void extractPeaks();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [src, isLargeFile]);

  // Real-time Web Audio visualizer while playing (especially useful for large >20 MB recordings)
  useEffect(() => {
    if (!isPlaying) {
      setLiveLevels(null);
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;

    let rafId = 0;
    try {
      if (!audioCtxRef.current) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.78;
          const source = ctx.createMediaElementSource(audio);
          source.connect(analyser);
          analyser.connect(ctx.destination);
          audioCtxRef.current = ctx;
          analyserRef.current = analyser;
          sourceNodeRef.current = source;
        }
      }
      if (audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      const analyser = analyserRef.current;
      if (analyser) {
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          const levels: number[] = [];
          const step = Math.max(1, Math.floor(data.length / 24));
          for (let i = 0; i < 24; i++) {
            const val = data[Math.min(data.length - 1, i * step)] / 255;
            levels.push(Math.max(0.12, val));
          }
          setLiveLevels(levels);
          rafId = window.requestAnimationFrame(tick);
        };
        rafId = window.requestAnimationFrame(tick);
      }
    } catch {
      // If cross-origin or already connected, keep audio playing normally without live analyser
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying]);

  // Cleanup AudioContext on unmount
  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
        analyserRef.current = null;
        sourceNodeRef.current = null;
      }
    };
  }, []);

  // Draw waveform bars on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(200, Math.round(rect.width));
    const height = Math.max(56, Math.round(rect.height));
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const progress = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
    const count = baseBars.length;
    const gap = 2.5;
    const barW = Math.max(2, (width - gap * (count - 1)) / count);
    const midY = height / 2;

    for (let i = 0; i < count; i++) {
      const ratio = i / count;
      let amp = baseBars[i];
      if (isPlaying && liveLevels && !decodedPeaks) {
        const liveIdx = i % liveLevels.length;
        amp = Math.min(1, amp * 0.55 + liveLevels[liveIdx] * 0.65);
      }
      const barH = Math.max(5, amp * (height - 10));
      const x = i * (barW + gap);
      const y = midY - barH / 2;
      const isPlayed = ratio <= progress;

      ctx.fillStyle = isPlayed ? '#38bdf8' : 'rgba(255, 255, 255, 0.24)';
      ctx.beginPath();
      const radius = Math.min(barW / 2, 3);
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, barW, barH, radius);
      } else {
        ctx.rect(x, y, barW, barH);
      }
      ctx.fill();
    }

    // Playhead indicator line
    if (duration > 0) {
      const px = Math.min(width - 1, Math.max(1, progress * width));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px - 1, 2, 2, height - 4);
    }

    ctx.restore();
  }, [baseBars, currentTime, duration, isPlaying, liveLevels, decodedPeaks]);

  // Keyboard shortcuts: Space (play/pause), Left/Right (±15s)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft' && !e.shiftKey) {
        e.preventDefault();
        seekBy(-15);
      } else if (e.key === 'ArrowRight' && !e.shiftKey) {
        e.preventDefault();
        seekBy(15);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      if (audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      void audio.play().catch(() => setAudioError(true));
    } else {
      audio.pause();
    }
  };

  const seekBy = (delta: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration;
    const next = Math.max(0, Math.min(dur || Infinity, audio.currentTime + delta));
    audio.currentTime = next;
    setCurrentTime(next);
  };

  const handleWaveformSeek = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const nextTime = ratio * duration;
    audio.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number]);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  const toggleMute = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const next = !muted;
    audio.muted = next;
    setMuted(next);
  };

  return (
    <div
      data-viewer-ui="true"
      onClick={(e) => e.stopPropagation()}
      className="relative z-10 w-full max-w-xl bg-[#121318] border border-white/15 rounded-3xl p-5 sm:p-7 shadow-2xl space-y-5"
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        autoPlay={autoPlay}
        crossOrigin={src.startsWith('blob:') ? undefined : 'anonymous'}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
          e.currentTarget.playbackRate = playbackRate;
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onError={() => setAudioError(true)}
      />

      {/* Header */}
      <div className="flex items-center gap-3.5">
        <div
          className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 border transition-all ${
            isPlaying
              ? 'bg-sky-500/20 border-sky-400/40 text-sky-300 shadow-[0_0_24px_rgba(56,189,248,0.25)]'
              : 'bg-white/10 border-white/10 text-zinc-200'
          }`}
        >
          <Music className={`w-7 h-7 ${isPlaying ? 'animate-pulse' : ''}`} />
        </div>
        <div className="min-w-0 flex-1 text-left">
          <h4 className="text-[15px] sm:text-[16px] font-bold text-white truncate">{title}</h4>
          <p className="text-[12px] text-zinc-400 truncate mt-0.5">
            {subtitle || (fileSizeMB ? `${fileSizeMB.toFixed(2)} MB` : 'ไฟล์เสียง')}
            {decodedPeaks
              ? ' • คลื่นเสียงจริง'
              : isLargeFile
              ? ' • โหมดประหยัด RAM (คลื่นสด)'
              : decodingWave
              ? ' • กำลังสร้างคลื่นเสียง...'
              : ''}
          </p>
        </div>
      </div>

      {/* Waveform Seekbar Canvas */}
      <div className="space-y-2">
        <div className="relative rounded-2xl bg-black/45 border border-white/10 px-3 py-3">
          <canvas
            ref={canvasRef}
            onClick={handleWaveformSeek}
            title="คลิกที่คลื่นเสียงเพื่อเลื่อนตำแหน่ง"
            className="w-full h-16 sm:h-20 block cursor-pointer"
          />
          {decodingWave && (
            <div className="pointer-events-none absolute top-2 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/70 text-[10px] text-zinc-300">
              <Loader2 className="w-3 h-3 animate-spin" />
              วิเคราะห์คลื่น
            </div>
          )}
        </div>

        {/* Time labels */}
        <div className="flex items-center justify-between text-[11.5px] text-zinc-400 tabular-nums px-0.5">
          <span>{formatAudioTime(currentTime)}</span>
          <span>{duration > 0 ? formatAudioTime(duration) : initialDuration || '--:--'}</span>
        </div>
      </div>

      {audioError ? (
        <p className="text-[12.5px] text-amber-300 bg-amber-500/10 border border-amber-400/20 rounded-xl px-3.5 py-2.5 text-center">
          เบราว์เซอร์ไม่รองรับการเล่นไฟล์เสียงรูปแบบนี้โดยตรง สามารถกดปุ่มดาวน์โหลดด้านบนเพื่อเปิดฟังได้
        </p>
      ) : (
        /* Main Transport Controls */
        <div className="flex items-center justify-between gap-2 pt-1">
          {/* Speed button */}
          <button
            type="button"
            onClick={cycleSpeed}
            title="เปลี่ยนความเร็วการเล่น"
            className="px-2.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/10 text-zinc-200 text-[12px] font-semibold tabular-nums min-w-[48px] transition-colors"
          >
            {playbackRate}x
          </button>

          {/* -15s / Play-Pause / +15s */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => seekBy(-15)}
              aria-label="ถอยหลัง 15 วินาที"
              title="ถอยหลัง 15 วิ"
              className="p-2.5 rounded-xl bg-white/[0.07] hover:bg-white/15 text-zinc-200 inline-flex items-center gap-1 text-[11px] font-medium transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span className="tabular-nums">15</span>
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'หยุดชั่วคราว' : 'เล่นเสียง'}
              className="w-13 h-13 p-3.5 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 shadow-lg flex items-center justify-center transition-transform active:scale-95"
            >
              {isPlaying ? (
                <Pause className="w-6 h-6 fill-zinc-950" />
              ) : (
                <Play className="w-6 h-6 fill-zinc-950 ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => seekBy(15)}
              aria-label="ไปข้างหน้า 15 วินาที"
              title="ไปข้างหน้า 15 วิ"
              className="p-2.5 rounded-xl bg-white/[0.07] hover:bg-white/15 text-zinc-200 inline-flex items-center gap-1 text-[11px] font-medium transition-colors"
            >
              <span className="tabular-nums">15</span>
              <RotateCw className="w-4 h-4" />
            </button>
          </div>

          {/* Volume control */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
              className="p-2 rounded-xl bg-white/[0.07] hover:bg-white/15 text-zinc-200 transition-colors"
            >
              {muted || volume === 0 ? (
                <VolumeX className="w-4 h-4 text-zinc-400" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                setMuted(v === 0);
                if (audioRef.current) {
                  audioRef.current.volume = v;
                  audioRef.current.muted = v === 0;
                }
              }}
              aria-label="ระดับเสียง"
              className="hidden sm:block w-16 accent-sky-400 cursor-pointer"
            />
          </div>
        </div>
      )}

      <p className="hidden sm:block text-[11px] text-zinc-500 text-center">
        Space เล่น/หยุด • ← / → กรอ ±15 วิ • คลิกที่คลื่นเสียงเพื่อข้ามช่วงได้ทันที
      </p>
    </div>
  );
};
