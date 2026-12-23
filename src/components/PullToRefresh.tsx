import React, { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';

interface PullToRefreshProps {
  onRefresh: () => Promise<void> | void;
  disabled?: boolean;
}

const TRIGGER_THRESHOLD = 70;
const MAX_PULL = 110;

function hasScrolledAncestor(el: EventTarget | null): boolean {
  let node = el instanceof HTMLElement ? el : null;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node.scrollTop > 0) {
      const style = window.getComputedStyle(node);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

export function PullToRefresh({ onRefresh, disabled = false }: PullToRefreshProps) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const onRefreshRef = useRef(onRefresh);
  const disabledRef = useRef(disabled);
  const refreshingRef = useRef(refreshing);
  onRefreshRef.current = onRefresh;
  disabledRef.current = disabled;
  refreshingRef.current = refreshing;

  const gestureRef = useRef<{
    active: boolean;
    decided: boolean;
    startX: number;
    startY: number;
    currentPull: number;
  }>({
    active: false,
    decided: false,
    startX: 0,
    startY: 0,
    currentPull: 0,
  });

  useEffect(() => {
    const onTouchStart = (e: TouchEvent) => {
      if (disabledRef.current || refreshingRef.current) return;
      if (e.touches.length !== 1) return;
      if (window.scrollY > 0) return;

      const target = e.target as Element | null;
      if (
        target?.closest(
          '[role="dialog"], [data-no-ptr="true"], input, textarea, select, [contenteditable="true"]'
        )
      ) {
        return;
      }
      if (hasScrolledAncestor(e.target)) return;

      const touch = e.touches[0];
      gestureRef.current = {
        active: true,
        decided: false,
        startX: touch.clientX,
        startY: touch.clientY,
        currentPull: 0,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const g = gestureRef.current;
      if (!g.active || disabledRef.current || refreshingRef.current) return;
      if (e.touches.length !== 1) {
        g.active = false;
        g.currentPull = 0;
        setPullDistance(0);
        return;
      }

      const touch = e.touches[0];
      const dx = touch.clientX - g.startX;
      const dy = touch.clientY - g.startY;

      if (!g.decided) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        // Abort if moving horizontally or scrolling up
        if (Math.abs(dx) > Math.abs(dy) || dy <= 0 || window.scrollY > 0) {
          g.active = false;
          g.currentPull = 0;
          setPullDistance(0);
          return;
        }
        g.decided = true;
      }

      if (dy <= 0) {
        g.currentPull = 0;
        setPullDistance(0);
        return;
      }

      // Smooth resistance curve
      const damped = Math.min(MAX_PULL, Math.round(dy * 0.52));
      g.currentPull = damped;
      setPullDistance(damped);

      if (damped > 6 && e.cancelable) {
        e.preventDefault();
      }
    };

    const finishGesture = async () => {
      const g = gestureRef.current;
      if (!g.active) return;
      const finalPull = g.currentPull;
      g.active = false;
      g.decided = false;
      g.currentPull = 0;

      if (finalPull >= TRIGGER_THRESHOLD && !disabledRef.current && !refreshingRef.current) {
        setRefreshing(true);
        setPullDistance(TRIGGER_THRESHOLD);
        const startTime = Date.now();
        try {
          await onRefreshRef.current();
        } finally {
          const elapsed = Date.now() - startTime;
          const wait = Math.max(0, 450 - elapsed);
          window.setTimeout(() => {
            setRefreshing(false);
            setPullDistance(0);
          }, wait);
        }
      } else {
        setPullDistance(0);
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', finishGesture, { passive: true });
    window.addEventListener('touchcancel', finishGesture, { passive: true });

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', finishGesture);
      window.removeEventListener('touchcancel', finishGesture);
    };
  }, []);

  if (pullDistance <= 0 && !refreshing) return null;

  const readyToRelease = pullDistance >= TRIGGER_THRESHOLD;
  const translateY = Math.min(82, Math.max(0, pullDistance));
  const opacity = refreshing ? 1 : Math.min(1, pullDistance / 36);
  const rotation = Math.min(180, (pullDistance / TRIGGER_THRESHOLD) * 180);

  return (
    <div
      aria-live="polite"
      className="fixed left-1/2 z-[90] pointer-events-none transition-transform duration-150 ease-out"
      style={{
        top: 'calc(0.5rem + env(safe-area-inset-top))',
        transform: `translate(-50%, ${translateY - 40}px)`,
        opacity,
      }}
    >
      <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#121318]/95 border border-white/15 shadow-[0_8px_28px_rgba(0,0,0,0.45)] backdrop-blur-md text-[12px] font-medium text-zinc-100 whitespace-nowrap">
        {refreshing ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
            <span>กำลังซิงค์...</span>
          </>
        ) : (
          <>
            <RefreshCw
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                readyToRelease ? 'text-emerald-300' : 'text-zinc-300'
              }`}
              style={{ transform: `rotate(${rotation}deg)` }}
            />
            <span>{readyToRelease ? 'ปล่อยเพื่อซิงค์' : 'ปัดลงเพื่อซิงค์'}</span>
          </>
        )}
      </div>
    </div>
  );
}
