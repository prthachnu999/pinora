import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Loader2,
  Flag,
  Sparkles,
  Trash2,
  AudioWaveform,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { AudioMarker } from '../types/pinora';

interface AudioWaveformPlayerProps {
  src: string;
  title: string;
  subtitle?: string;
  itemId?: string;
  fileSizeMB?: number;
  initialDuration?: string;
  autoPlay?: boolean;
  markers?: AudioMarker[];
  onChangeMarkers?: (next: AudioMarker[]) => void;
  onOpenAi?: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;
const MAX_AUTO_DECODE_MB = 25;
const PEAKS_PER_SECOND = 10; // 10 bars per second for smooth timeline scrolling
const BAR_STEP_PX = 6; // 6px per 0.1s => 60px per second on the scrolling ruler
const PEAKS_DB_NAME = 'pinora_waveform_peaks_v1';
const PEAKS_STORE = 'peaks';

function openPeaksDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PEAKS_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PEAKS_STORE)) {
        db.createObjectStore(PEAKS_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getCachedPeaks(key: string): Promise<Uint8Array | null> {
  try {
    const db = await openPeaksDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PEAKS_STORE, 'readonly');
      const req = tx.objectStore(PEAKS_STORE).get(key);
      req.onsuccess = () => {
        const val = req.result;
        resolve(val instanceof Uint8Array ? val : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function saveCachedPeaks(key: string, peaks: Uint8Array): Promise<void> {
  try {
    const db = await openPeaksDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PEAKS_STORE, 'readwrite');
      tx.objectStore(PEAKS_STORE).put(peaks, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore cache write errors
  }
}

function formatBigTimerParts(seconds: number): { dim: string; bright: string } {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.floor((safe % 1) * 100);

  const full =
    hrs > 0
      ? `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs
          .toString()
          .padStart(2, '0')}.${cs.toString().padStart(2, '0')}`
      : `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${cs
          .toString()
          .padStart(2, '0')}`;

  // Dim leading zeros/colons like Voice Recorder ("00:0" dim, "5.92" bright)
  let firstNonZero = full.length;
  for (let i = 0; i < full.length; i++) {
    const ch = full[i];
    if (ch >= '1' && ch <= '9') {
      firstNonZero = i;
      break;
    }
  }
  if (firstNonZero === full.length) {
    return { dim: full, bright: '' };
  }
  return { dim: full.slice(0, firstNonZero), bright: full.slice(firstNonZero) };
}

function formatHms(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs
    .toString()
    .padStart(2, '0')}`;
}

function formatRulerTick(seconds: number): string {
  if (seconds < 0) return '';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function fallbackPeakAt(seed: number, idx: number): number {
  let x = (seed ^ Math.imul(idx + 1, 2654435761)) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 1597334677) >>> 0;
  x ^= x >>> 16;
  const n = (x % 1000) / 1000;
  // Create natural speech-like phrase clusters (loud bursts + brief pauses)
  const phrase = Math.sin(idx * 0.17 + (seed % 11)) * 0.5 + 0.5;
  const micro = Math.sin(idx * 0.53) * 0.25 + 0.75;
  return Math.max(0.06, Math.min(0.95, n * phrase * micro));
}

export const AudioWaveformPlayer: React.FC<AudioWaveformPlayerProps> = ({
  src,
  title,
  subtitle,
  itemId,
  fileSizeMB,
  initialDuration,
  autoPlay = false,
  markers = [],
  onChangeMarkers,
  onOpenAi,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Web Audio graph refs (shared for Clear Voice EQ + live amplitude sampling)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const hpFilterRef = useRef<BiquadFilterNode | null>(null);
  const voiceBoostRef = useRef<BiquadFilterNode | null>(null);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);

  // Live-recorded amplitudes for large files (>25 MB) as they play
  const liveRecordedPeaksRef = useRef<Map<number, number>>(new Map());
  const dragScrubRef = useRef<{ startX: number; startTime: number; wasPlaying: boolean } | null>(
    null
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [audioError, setAudioError] = useState(false);

  const [clearVoice, setClearVoice] = useState(false);
  const [showMarkersList, setShowMarkersList] = useState(false);
  const [decodingWave, setDecodingWave] = useState(false);
  const [decodedPeaks, setDecodedPeaks] = useState<Uint8Array | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const seed = useMemo(() => hashSeed(`${title}:${fileSizeMB || 0}`), [title, fileSizeMB]);
  const cacheKey = useMemo(
    () => (itemId ? `wf_${itemId}` : `wf_${seed}_${Math.round((fileSizeMB || 0) * 100)}`),
    [itemId, seed, fileSizeMB]
  );
  const isLargeFile = Boolean(fileSizeMB && fileSizeMB > MAX_AUTO_DECODE_MB);

  const sortedMarkers = useMemo(
    () => [...markers].sort((a, b) => a.timeSec - b.timeSec),
    [markers]
  );

  // Decode real waveform peaks (automatic for <= 25 MB, or on-demand via button for large files)
  const runFullDecode = async (signal?: AbortSignal) => {
    setDecodingWave(true);
    try {
      const res = await fetch(src, { signal });
      if (!res.ok) return;
      const buf = await res.arrayBuffer();
      if (signal?.aborted) return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      try {
        const decoded = await ctx.decodeAudioData(buf.slice(0));
        if (signal?.aborted) return;
        const channel = decoded.getChannelData(0);
        const totalPeaks = Math.max(20, Math.ceil(decoded.duration * PEAKS_PER_SECOND));
        const samplesPerPeak = Math.max(1, Math.floor(channel.length / totalPeaks));
        const out = new Uint8Array(totalPeaks);
        let maxRms = 0.001;
        const raw = new Float32Array(totalPeaks);

        for (let i = 0; i < totalPeaks; i++) {
          const start = i * samplesPerPeak;
          const end = Math.min(channel.length, start + samplesPerPeak);
          const step = Math.max(1, Math.floor((end - start) / 64));
          let sumSq = 0;
          let count = 0;
          for (let j = start; j < end; j += step) {
            const v = channel[j];
            sumSq += v * v;
            count += 1;
          }
          const rms = Math.sqrt(sumSq / Math.max(1, count));
          raw[i] = rms;
          if (rms > maxRms) maxRms = rms;
        }
        for (let i = 0; i < totalPeaks; i++) {
          out[i] = Math.min(255, Math.max(12, Math.round((raw[i] / maxRms) * 255)));
        }
        setDecodedPeaks(out);
        void saveCachedPeaks(cacheKey, out);
      } finally {
        void ctx.close().catch(() => {});
      }
    } catch {
      // Fall back gracefully if file cannot be decoded in RAM
    } finally {
      if (!signal?.aborted) setDecodingWave(false);
    }
  };

  // Load cached peaks or auto-decode for files <= 25 MB
  useEffect(() => {
    setDecodedPeaks(null);
    setAudioError(false);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    liveRecordedPeaksRef.current.clear();

    let cancelled = false;
    const controller = new AbortController();

    void (async () => {
      const cached = await getCachedPeaks(cacheKey);
      if (cancelled) return;
      if (cached && cached.length > 0) {
        setDecodedPeaks(cached);
        return;
      }
      if (!isLargeFile) {
        await runFullDecode(controller.signal);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, cacheKey, isLargeFile]);

  // Initialize Web Audio Graph lazily on play or when Clear Voice is toggled
  const ensureAudioGraph = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audioCtxRef.current) {
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audio);

      // High-pass filter: cuts low-frequency rumble/AC noise when Clear Voice is ON
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = clearVoice ? 110 : 10;

      // Presence peaking filter: boosts human voice clarity (2.6 kHz) when Clear Voice is ON
      const boost = ctx.createBiquadFilter();
      boost.type = 'peaking';
      boost.frequency.value = 2600;
      boost.Q.value = 1.1;
      boost.gain.value = clearVoice ? 5.5 : 0;

      // Dynamics compressor: evens out quiet & loud speakers when Clear Voice is ON
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = clearVoice ? -24 : 0;
      comp.knee.value = 18;
      comp.ratio.value = clearVoice ? 4 : 1;
      comp.attack.value = 0.005;
      comp.release.value = 0.18;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;

      source.connect(hp);
      hp.connect(boost);
      boost.connect(comp);
      comp.connect(analyser);
      analyser.connect(ctx.destination);

      audioCtxRef.current = ctx;
      sourceNodeRef.current = source;
      hpFilterRef.current = hp;
      voiceBoostRef.current = boost;
      compressorRef.current = comp;
      analyserRef.current = analyser;
    } catch {
      // Keep native playback untouched if Web Audio cannot attach
    }
  };

  // Apply Clear Voice filter parameters live
  useEffect(() => {
    if (clearVoice) {
      ensureAudioGraph();
    }
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (hpFilterRef.current) {
      hpFilterRef.current.frequency.setTargetAtTime(clearVoice ? 110 : 10, now, 0.05);
    }
    if (voiceBoostRef.current) {
      voiceBoostRef.current.gain.setTargetAtTime(clearVoice ? 5.5 : 0, now, 0.05);
    }
    if (compressorRef.current) {
      compressorRef.current.threshold.setTargetAtTime(clearVoice ? -24 : 0, now, 0.05);
      compressorRef.current.ratio.setTargetAtTime(clearVoice ? 4 : 1, now, 0.05);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearVoice]);

  // Smooth 60fps animation loop while playing (updates high-precision timer + live peak sampling)
  useEffect(() => {
    if (!isPlaying) return;
    ensureAudioGraph();
    let rafId = 0;
    const timeDomain = analyserRef.current
      ? new Uint8Array(analyserRef.current.fftSize)
      : null;

    const tick = () => {
      const audio = audioRef.current;
      if (audio && !dragScrubRef.current) {
        const t = audio.currentTime;
        setCurrentTime(t);

        // Capture real live loudness onto timeline for large non-decoded files
        if (!decodedPeaks && analyserRef.current && timeDomain) {
          analyserRef.current.getByteTimeDomainData(timeDomain);
          let sumSq = 0;
          for (let i = 0; i < timeDomain.length; i++) {
            const v = (timeDomain[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / timeDomain.length);
          const amp = Math.min(1, Math.max(0.08, rms * 3.4));
          const peakIdx = Math.floor(t * PEAKS_PER_SECOND);
          const prev = liveRecordedPeaksRef.current.get(peakIdx) || 0;
          if (amp > prev) {
            liveRecordedPeaksRef.current.set(peakIdx, amp);
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, decodedPeaks]);

  // Cleanup AudioContext on unmount
  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
        sourceNodeRef.current = null;
        analyserRef.current = null;
        hpFilterRef.current = null;
        voiceBoostRef.current = null;
        compressorRef.current = null;
      }
    };
  }, []);

  // Draw Scrolling Timeline Waveform + Time Ruler + Center Red Playhead + Marker Flags
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(240, Math.round(rect.width));
    const height = Math.max(140, Math.round(rect.height));
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const centerX = width / 2;
    const rulerHeight = 28;
    const waveTop = rulerHeight + 10;
    const waveBottom = height - 14;
    const waveMidY = (waveTop + waveBottom) / 2;
    const maxAmpH = Math.max(24, (waveBottom - waveTop) / 2 - 4);
    const pxPerSec = PEAKS_PER_SECOND * BAR_STEP_PX; // 60 px / sec
    const maxTime = duration > 0 ? duration : 3600;

    // 1. Time Ruler (ticks every 0.5s, labels every 2s)
    const visibleHalfSec = centerX / pxPerSec + 1;
    const minSec = Math.max(0, Math.floor((currentTime - visibleHalfSec) * 2) / 2);
    const maxSec = Math.min(maxTime, Math.ceil((currentTime + visibleHalfSec) * 2) / 2);

    ctx.font = '500 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    for (let s = minSec; s <= maxSec + 0.001; s = Math.round((s + 0.5) * 10) / 10) {
      const x = centerX + (s - currentTime) * pxPerSec;
      if (x < -20 || x > width + 20) continue;
      const isMajor = Math.abs(s % 2) < 0.01;
      ctx.fillStyle = isMajor ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.18)';
      ctx.fillRect(Math.round(x), isMajor ? 18 : 22, 1, isMajor ? 8 : 4);
      if (isMajor) {
        ctx.fillStyle = 'rgba(255,255,255,0.52)';
        ctx.fillText(formatRulerTick(s), x, 3);
      }
    }

    // 2. Baseline dots before 00:00 (just like Voice Recorder!)
    const zeroX = centerX - currentTime * pxPerSec;
    if (zeroX > 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      for (let x = zeroX - 6; x >= 0; x -= 6) {
        ctx.fillRect(x, waveMidY - 1, 2, 2);
      }
    }

    // 3. Scrolling Waveform Bars
    const startIdx = Math.max(0, Math.floor((currentTime - visibleHalfSec) * PEAKS_PER_SECOND));
    const endIdx = Math.min(
      Math.ceil(maxTime * PEAKS_PER_SECOND),
      Math.ceil((currentTime + visibleHalfSec) * PEAKS_PER_SECOND)
    );

    const barWidth = 2;
    for (let idx = startIdx; idx <= endIdx; idx++) {
      const barTime = idx / PEAKS_PER_SECOND;
      const x = centerX + (barTime - currentTime) * pxPerSec;
      if (x < -4 || x > width + 4) continue;

      let amp: number;
      if (decodedPeaks && idx < decodedPeaks.length) {
        amp = decodedPeaks[idx] / 255;
      } else {
        const liveVal = liveRecordedPeaksRef.current.get(idx);
        amp = liveVal !== undefined ? liveVal : fallbackPeakAt(seed, idx);
      }

      const halfH = Math.max(2, amp * maxAmpH);
      const isPlayed = barTime <= currentTime;
      ctx.fillStyle = isPlayed ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.24)';
      ctx.fillRect(Math.round(x) - barWidth / 2, waveMidY - halfH, barWidth, halfH * 2);
    }

    // 4. Bookmark flags on the timeline
    for (const mk of sortedMarkers) {
      const mx = centerX + (mk.timeSec - currentTime) * pxPerSec;
      if (mx < -10 || mx > width + 10) continue;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(mx, rulerHeight);
      ctx.lineTo(mx, waveBottom);
      ctx.stroke();

      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(mx, rulerHeight + 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Center Red Playhead Line + Top/Bottom Dots
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(centerX, rulerHeight - 2);
    ctx.lineTo(centerX, waveBottom + 4);
    ctx.stroke();

    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(centerX, rulerHeight - 2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(centerX, waveBottom + 4, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }, [currentTime, duration, decodedPeaks, seed, sortedMarkers]);

  // Keyboard shortcuts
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
        seekBy(-5);
      } else if (e.key === 'ArrowRight' && !e.shiftKey) {
        e.preventDefault();
        seekBy(5);
      } else if (e.key.toLowerCase() === 'm' && onChangeMarkers) {
        e.preventDefault();
        addMarkerAtCurrent();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      ensureAudioGraph();
      void audio.play().catch(() => setAudioError(true));
    } else {
      audio.pause();
    }
  };

  const seekTo = (nextTime: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const maxD = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration;
    const clamped = Math.max(0, Math.min(maxD || Infinity, nextTime));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const seekBy = (delta: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    seekTo(audio.currentTime + delta);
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

  const addMarkerAtCurrent = () => {
    if (!onChangeMarkers) return;
    const t = Math.round(currentTime * 10) / 10;
    const existingNear = markers.find((m) => Math.abs(m.timeSec - t) < 0.8);
    if (existingNear) {
      setShowMarkersList(true);
      return;
    }
    const newMarker: AudioMarker = {
      id: `mk_${Date.now().toString(36)}`,
      timeSec: t,
      label: `จุดสำคัญ ${formatRulerTick(t)}`,
    };
    onChangeMarkers([...markers, newMarker]);
    setShowMarkersList(true);
  };

  const removeMarker = (id: string) => {
    if (!onChangeMarkers) return;
    onChangeMarkers(markers.filter((m) => m.id !== id));
  };

  // Pointer drag scrubbing on scrolling waveform
  const handleWavePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const audio = audioRef.current;
    if (!audio) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const wasPlaying = !audio.paused;
    if (wasPlaying) audio.pause();
    dragScrubRef.current = {
      startX: e.clientX,
      startTime: audio.currentTime,
      wasPlaying,
    };
    setIsScrubbing(true);
  };

  const handleWavePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragScrubRef.current) return;
    const dx = e.clientX - dragScrubRef.current.startX;
    const pxPerSec = PEAKS_PER_SECOND * BAR_STEP_PX;
    // Drag left -> move forward in time; drag right -> move backward
    const nextTime = dragScrubRef.current.startTime - dx / pxPerSec;
    seekTo(nextTime);
  };

  const handleWavePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragScrubRef.current) return;
    const { wasPlaying } = dragScrubRef.current;
    dragScrubRef.current = null;
    setIsScrubbing(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    if (wasPlaying && audioRef.current) {
      void audioRef.current.play().catch(() => {});
    }
  };

  const timerParts = formatBigTimerParts(currentTime);
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div
      data-viewer-ui="true"
      onClick={(e) => e.stopPropagation()}
      className="relative z-10 w-full max-w-2xl bg-[#0D0E12] border border-white/15 rounded-3xl p-4 sm:p-6 shadow-2xl space-y-4 select-none"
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
        onTimeUpdate={(e) => {
          if (!isPlaying && !dragScrubRef.current) {
            setCurrentTime(e.currentTarget.currentTime);
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onError={() => setAudioError(true)}
      />

      {/* Top Meta Row */}
      <div className="flex items-center justify-between gap-2 text-left">
        <div className="min-w-0">
          <h4 className="text-[14.5px] sm:text-[15.5px] font-bold text-white truncate">{title}</h4>
          <p className="text-[11.5px] text-zinc-400 truncate">
            {subtitle || (fileSizeMB ? `${fileSizeMB.toFixed(2)} MB` : 'ไฟล์เสียง')}
            {decodedPeaks
              ? ' • คลื่นเสียงจริง'
              : decodingWave
              ? ' • กำลังวิเคราะห์คลื่นเสียง...'
              : isLargeFile
              ? ' • โหมดประหยัด RAM'
              : ''}
          </p>
        </div>

        {/* On-demand real waveform decode button for >25 MB files */}
        {!decodedPeaks && isLargeFile && !decodingWave && (
          <button
            type="button"
            onClick={() => void runFullDecode()}
            title="วิเคราะห์คลื่นเสียงจริงทั้งไฟล์และแคชไว้ในเครื่อง"
            className="shrink-0 px-2.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/15 border border-white/10 text-[11px] text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
          >
            <AudioWaveform className="w-3.5 h-3.5 text-sky-300" />
            <span className="hidden sm:inline">สร้างคลื่นจริง</span>
          </button>
        )}
        {decodingWave && (
          <span className="shrink-0 px-2.5 py-1 rounded-xl bg-white/[0.06] text-[11px] text-sky-300 inline-flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin" />
            วิเคราะห์คลื่น...
          </span>
        )}
      </div>

      {/* Big Precision Timer (Voice Recorder style) */}
      <div className="text-center py-1">
        <div className="text-[36px] sm:text-[46px] font-semibold tracking-tight tabular-nums leading-none">
          <span className="text-zinc-600">{timerParts.dim}</span>
          <span className="text-white">{timerParts.bright}</span>
        </div>
      </div>

      {/* Scrolling Timeline Waveform Canvas */}
      <div className="relative rounded-2xl bg-black/70 border border-white/10 overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handleWavePointerDown}
          onPointerMove={handleWavePointerMove}
          onPointerUp={handleWavePointerUp}
          onPointerCancel={handleWavePointerUp}
          title="ลากซ้าย-ขวาเพื่อเลื่อนเวลาอย่างละเอียด"
          className={`w-full h-40 sm:h-44 block touch-none ${
            isScrubbing ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        />
        <span className="pointer-events-none absolute bottom-1.5 right-2.5 text-[10px] text-zinc-500">
          ลากคลื่นซ้าย-ขวาเพื่อกรอละเอียด
        </span>
      </div>

      {/* Feature Pill Controls (AI / Clear Voice / Bookmarks / Speed) */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {onOpenAi && (
          <button
            type="button"
            onClick={onOpenAi}
            className="px-3 py-1.5 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 border bg-sky-500/20 hover:bg-sky-500/30 border-sky-400/40 text-sky-200 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI ถอดเสียง / สรุป
          </button>
        )}
        <button
          type="button"
          onClick={() => setClearVoice((v) => !v)}
          className={`px-3 py-1.5 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 border transition-all ${
            clearVoice
              ? 'bg-sky-500/20 border-sky-400/45 text-sky-200 shadow-[0_0_16px_rgba(56,189,248,0.2)]'
              : 'bg-white/[0.06] border-white/10 text-zinc-300 hover:bg-white/10'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          Clear Voice {clearVoice ? 'ON' : ''}
        </button>

        {onChangeMarkers && (
          <button
            type="button"
            onClick={() => setShowMarkersList((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-[12px] font-medium inline-flex items-center gap-1.5 border transition-colors ${
              showMarkersList || sortedMarkers.length > 0
                ? 'bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/25'
                : 'bg-white/[0.06] border-white/10 text-zinc-300 hover:bg-white/10'
            }`}
          >
            <Flag className="w-3.5 h-3.5" />
            ธงที่ปัก ({sortedMarkers.length})
            {sortedMarkers.length > 0 &&
              (showMarkersList ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              ))}
          </button>
        )}

        <button
          type="button"
          onClick={cycleSpeed}
          title="เปลี่ยนความเร็วการเล่น"
          className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/15 border border-white/10 text-zinc-200 text-[12px] font-semibold tabular-nums transition-colors"
        >
          ความเร็ว {playbackRate}x
        </button>
      </div>

      {/* Collapsible Bookmarks Drawer */}
      {onChangeMarkers && showMarkersList && (
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 space-y-2 max-h-36 overflow-y-auto text-left">
          {sortedMarkers.length === 0 ? (
            <p className="text-[12px] text-zinc-400 text-center py-1">
              ยังไม่มีจุดที่ปักธง กดปุ่มธงด้านล่างซ้ายเพื่อมาร์กช่วงสำคัญได้เลย
            </p>
          ) : (
            sortedMarkers.map((mk) => (
              <div
                key={mk.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-black/35 hover:bg-white/[0.08] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => seekTo(mk.timeSec)}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left"
                >
                  <Flag className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="text-[12px] font-mono text-amber-300 tabular-nums shrink-0">
                    {formatRulerTick(mk.timeSec)}
                  </span>
                  <span className="text-[12px] text-zinc-200 truncate">
                    {mk.label || 'จุดสำคัญ'}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="ลบธงนี้"
                  onClick={() => removeMarker(mk.id)}
                  className="p-1 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-white/10 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Full-Length Overview Seekbar */}
      <div className="space-y-1.5 pt-1">
        <div className="relative h-5 flex items-center">
          {/* Background track */}
          <div className="w-full h-2 rounded-full bg-white/15 overflow-hidden relative">
            <div
              className="h-full bg-white rounded-full"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {/* Marker dots on full seekbar */}
          {duration > 0 &&
            sortedMarkers.map((mk) => (
              <span
                key={mk.id}
                style={{ left: `${Math.min(100, Math.max(0, (mk.timeSec / duration) * 100))}%` }}
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-1.5 h-3 rounded-full bg-amber-400"
              />
            ))}
          {/* Interactive range input overlay */}
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(duration || 0, currentTime)}
            onChange={(e) => seekTo(Number(e.target.value))}
            aria-label="เลื่อนตำแหน่งเสียงทั้งไฟล์"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          {/* Visible thumb */}
          <span
            style={{ left: `${progressPct}%` }}
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-white border-2 border-zinc-950 shadow-md"
          />
        </div>

        <div className="flex items-center justify-between text-[11.5px] text-zinc-400 tabular-nums font-mono">
          <span>{formatHms(currentTime)}</span>
          <span>{duration > 0 ? formatHms(duration) : initialDuration || '00:00:00'}</span>
        </div>
      </div>

      {audioError ? (
        <p className="text-[12.5px] text-amber-300 bg-amber-500/10 border border-amber-400/20 rounded-xl px-3.5 py-2.5 text-center">
          เบราว์เซอร์ไม่รองรับการเล่นไฟล์เสียงรูปแบบนี้โดยตรง สามารถกดปุ่มดาวน์โหลดด้านบนเพื่อเปิดฟังได้
        </p>
      ) : (
        /* Bottom Transport Controls (Flag | -5s | Big Red Play | +5s | Volume) */
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={!onChangeMarkers}
            onClick={addMarkerAtCurrent}
            title="ปักธงช่วงเวลานี้ (คีย์ลัด M)"
            aria-label="ปักธงช่วงเวลานี้"
            className="p-2.5 rounded-xl bg-white/[0.06] hover:bg-amber-500/20 text-zinc-200 hover:text-amber-300 disabled:opacity-35 transition-colors"
          >
            <Flag className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3 sm:gap-5">
            <button
              type="button"
              onClick={() => seekBy(-5)}
              aria-label="ถอยหลัง 5 วินาที"
              title="ถอยหลัง 5 วิ"
              className="p-2.5 rounded-xl bg-white/[0.06] hover:bg-white/15 text-zinc-200 inline-flex items-center gap-1 text-[11.5px] font-medium transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span className="tabular-nums">5</span>
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'หยุดชั่วคราว' : 'เล่นเสียง'}
              className="w-14 h-14 rounded-full bg-rose-500 hover:bg-rose-400 text-white shadow-[0_0_24px_rgba(244,63,94,0.4)] flex items-center justify-center transition-transform active:scale-95"
            >
              {isPlaying ? (
                <Pause className="w-6 h-6 fill-white" />
              ) : (
                <Play className="w-6 h-6 fill-white ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => seekBy(5)}
              aria-label="ไปข้างหน้า 5 วินาที"
              title="ไปข้างหน้า 5 วิ"
              className="p-2.5 rounded-xl bg-white/[0.06] hover:bg-white/15 text-zinc-200 inline-flex items-center gap-1 text-[11.5px] font-medium transition-colors"
            >
              <span className="tabular-nums">5</span>
              <RotateCw className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
              className="p-2.5 rounded-xl bg-white/[0.06] hover:bg-white/15 text-zinc-200 transition-colors"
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
              className="hidden sm:block w-16 accent-rose-500 cursor-pointer"
            />
          </div>
        </div>
      )}

      <p className="hidden sm:block text-[11px] text-zinc-500 text-center">
        Space เล่น/หยุด • ← / → กรอ ±5 วิ • กด M ปักธง • ลากคลื่นเพื่อเลื่อนละเอียด
      </p>
    </div>
  );
};
