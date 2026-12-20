import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Film,
  FolderOpen,
  GripHorizontal,
  Home,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Link2,
  List,
  Lock,
  Maximize2,
  Pencil,
  Play,
  Plus,
  StickyNote,
  X,
} from 'lucide-react';
import { SmartThumb } from './SmartThumb';
import type { Board, SavedItem } from '../types/pinora';

export type FloatingSlotIndex = 0 | 1 | 2;

export interface FloatingWindowState {
  boardId: string;
  slotCol: FloatingSlotIndex;
  slotRow: FloatingSlotIndex;
  width: number;
  height: number;
  zOrder: number;
  viewMode: 'grid' | 'list';
}

type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const SLOT_LABELS: Record<string, string> = {
  '0:0': 'มุมซ้ายบน',
  '1:0': 'กลางบน',
  '2:0': 'มุมขวาบน',
  '0:1': 'ซ้ายกลาง',
  '1:1': 'ตรงกลาง',
  '2:1': 'ขวากลาง',
  '0:2': 'มุมซ้ายล่าง',
  '1:2': 'กลางล่าง',
  '2:2': 'มุมขวาล่าง',
};

export interface FloatingBoardWindowsProps {
  windows: FloatingWindowState[];
  boards: Board[];
  looseBoardId: string;
  privateLooseBoardId: string;
  looseItems: SavedItem[];
  privateLooseItems: SavedItem[];
  privateUnlocked: boolean;
  /** True when user drags a board card to the edge to reveal "+" slots */
  showPlusOverlay: boolean;
  draggingBoardId: string | null;
  /** Pointer/touch drag started from a board card (allows native mouse wheel + touch scroll!) */
  pointerBoardDrag?: { boardId: string; startX: number; startY: number; immediate?: boolean } | null;
  onEndPointerBoardDrag?: (didDrag: boolean) => void;
  externalDraggingItem: { itemId: string; sourceBoardId: string } | null;
  onDropBoardOnPlusSlot: (
    boardId: string,
    slotCol: FloatingSlotIndex,
    slotRow: FloatingSlotIndex
  ) => void;
  onUpdateWindow: (boardId: string, patch: Partial<FloatingWindowState>) => void;
  onBatchUpdateWindows: (patches: Record<string, Partial<FloatingWindowState>>) => void;
  onFocusWindow: (boardId: string) => void;
  onCloseWindow: (boardId: string) => void;
  onMoveItem: (sourceBoardId: string, itemId: string, targetBoardId: string) => void;
  onClearExternalDrag: () => void;
  onStartFloatingItemDrag?: (payload: { itemId: string; sourceBoardId: string }) => void;
  onEndFloatingItemDrag?: () => void;
  onRepositioningChange?: (active: boolean) => void;
  onOpenViewer: (item: SavedItem, list: SavedItem[]) => void;
  onOpenEdit: (boardId: string, item: SavedItem) => void;
  onAddItem: (boardId: string) => void;
}

const MIN_W = 220;
const MIN_H = 180;
const MAX_H = 560;
const PAD = 8;
const COL_GAP = 12;
const HEADER_OFFSET = 44;
const DEFAULT_ROW_H = 260;
const ROW_GAP = 16;

export const computeFloatingRowMetrics = (windows: FloatingWindowState[]) => {
  const rowMax: [number, number, number] = [DEFAULT_ROW_H, DEFAULT_ROW_H, DEFAULT_ROW_H];
  for (const w of windows) {
    const h = Math.min(MAX_H, Math.max(MIN_H, w.height));
    if (h > rowMax[w.slotRow]) rowMax[w.slotRow] = h;
  }
  const rowTops: [number, number, number] = [
    HEADER_OFFSET,
    HEADER_OFFSET + rowMax[0] + ROW_GAP,
    HEADER_OFFSET + rowMax[0] + ROW_GAP + rowMax[1] + ROW_GAP,
  ];
  const fullGridHeight = rowTops[2] + rowMax[2] + 24;
  let openBottom = 0;
  for (const w of windows) {
    const h = Math.min(MAX_H, Math.max(MIN_H, w.height));
    openBottom = Math.max(openBottom, rowTops[w.slotRow] + h + 24);
  }
  return { rowMax, rowTops, fullGridHeight, openBottom };
};

export const FloatingBoardWindows: React.FC<FloatingBoardWindowsProps> = ({
  windows,
  boards,
  looseBoardId,
  privateLooseBoardId,
  looseItems,
  privateLooseItems,
  privateUnlocked,
  showPlusOverlay,
  draggingBoardId,
  pointerBoardDrag,
  onEndPointerBoardDrag,
  externalDraggingItem,
  onDropBoardOnPlusSlot,
  onUpdateWindow,
  onBatchUpdateWindows,
  onFocusWindow,
  onCloseWindow,
  onMoveItem,
  onClearExternalDrag,
  onStartFloatingItemDrag,
  onEndFloatingItemDrag,
  onRepositioningChange,
  onOpenViewer,
  onOpenEdit,
  onAddItem,
}) => {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const dragPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const [zoneWidth, setZoneWidth] = useState<number>(1100);
  const [hoverPlusKey, setHoverPlusKey] = useState<string | null>(null);
  const [internalDrag, setInternalDrag] = useState<{
    itemId: string;
    sourceBoardId: string;
  } | null>(null);
  const [dropHoverBoardId, setDropHoverBoardId] = useState<string | null>(null);

  // Repositioning an already-open floating window between empty "+" slots
  const [repositioning, setRepositioning] = useState<{
    boardId: string;
    startX: number;
    startY: number;
    active: boolean;
    pointerX: number;
    pointerY: number;
    targetCol: FloatingSlotIndex | null;
    targetRow: FloatingSlotIndex | null;
  } | null>(null);

  // 8-direction resizing with non-overlapping neighbor compression & strict slot bounds
  const [resizing, setResizing] = useState<{
    boardId: string;
    dir: ResizeDir;
    slotCol: FloatingSlotIndex;
    slotRow: FloatingSlotIndex;
    startX: number;
    startY: number;
    origW: number;
    origH: number;
    origTrackW: [number, number, number];
    origWinW: [number | null, number | null, number | null];
    neighborIds: [string | null, string | null, string | null];
  } | null>(null);

  const showingSlots =
    (showPlusOverlay && Boolean(draggingBoardId)) || Boolean(repositioning?.active);

  const { rowMax, rowTops, fullGridHeight } = computeFloatingRowMetrics(windows);

  // Track the exact live width of the "บอร์ดทั้งหมด" container
  useEffect(() => {
    const el = layerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 160) setZoneWidth(w);
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateWidth);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, [windows.length, showingSlots]);

  useEffect(() => {
    if (!showPlusOverlay) setHoverPlusKey(null);
  }, [showPlusOverlay]);

  // Sync external pointer/touch board-card drag into repositioning so native mouse wheel + touch + edge scroll work 100%!
  useEffect(() => {
    if (!pointerBoardDrag) return;
    setRepositioning({
      boardId: pointerBoardDrag.boardId,
      startX: pointerBoardDrag.startX,
      startY: pointerBoardDrag.startY,
      active: Boolean(pointerBoardDrag.immediate),
      pointerX: pointerBoardDrag.startX,
      pointerY: pointerBoardDrag.startY,
      targetCol: null,
      targetRow: null,
    });
    dragPointerPosRef.current = { x: pointerBoardDrag.startX, y: pointerBoardDrag.startY };
  }, [pointerBoardDrag]);

  // Find the scroll container (supports both window and inner overflow-y-auto containers)
  const getScrollContainer = (el: HTMLElement | null): HTMLElement | null => {
    let cur = el?.parentElement || null;
    while (cur) {
      const oy = window.getComputedStyle(cur).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 2) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const scrollPageByY = (deltaY: number) => {
    const scroller = getScrollContainer(layerRef.current);
    if (scroller) {
      scroller.scrollBy(0, deltaY);
    } else {
      window.scrollBy(0, deltaY);
    }
  };

  useEffect(() => {
    const isActive = Boolean(repositioning?.active);
    onRepositioningChange?.(isActive);
    if (!isActive) return;
    window.getSelection()?.removeAllRanges();
    const prevUserSelect = document.body.style.userSelect;
    const prevWebkitUserSelect = (document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string }).webkitUserSelect || '';
    document.body.style.userSelect = 'none';
    (document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string }).webkitUserSelect = 'none';
    return () => {
      document.body.style.userSelect = prevUserSelect;
      (document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string }).webkitUserSelect = prevWebkitUserSelect;
    };
  }, [repositioning?.active, onRepositioningChange]);

  // Smooth edge auto-scroll (works alongside native mouse wheel & touch scroll!)
  useEffect(() => {
    if (!showingSlots) {
      dragPointerPosRef.current = null;
      return;
    }
    const onWindowTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) {
        dragPointerPosRef.current = { x: t.clientX, y: t.clientY };
      }
    };
    window.addEventListener('touchmove', onWindowTouchMove, { passive: true });
    let rafId = 0;
    const step = () => {
      const pos = dragPointerPosRef.current;
      if (pos !== null) {
        const vh = window.innerHeight;
        const edgeZone = 115;
        if (pos.y > vh - edgeZone) {
          const ratio = Math.min(1, (pos.y - (vh - edgeZone)) / edgeZone);
          scrollPageByY(Math.round(7 + ratio * 18));
        } else if (pos.y < edgeZone) {
          const ratio = Math.min(1, (edgeZone - pos.y) / edgeZone);
          scrollPageByY(-Math.round(7 + ratio * 18));
        }
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      window.removeEventListener('touchmove', onWindowTouchMove);
      window.cancelAnimationFrame(rafId);
      dragPointerPosRef.current = null;
    };
  }, [showingSlots]);

  // Slots occupied by OTHER boards cannot show "+" and cannot be dropped onto
  const movingBoardId = repositioning?.active ? repositioning.boardId : draggingBoardId;
  const occupiedSlotKeys = new Set<string>();
  for (const w of windows) {
    if (w.boardId !== movingBoardId) {
      occupiedSlotKeys.add(`${w.slotCol}:${w.slotRow}`);
    }
  }

  // Handle pointer/touch dragging of a floating window title bar OR board-card grip -> snap ONLY to empty "+" slots
  useEffect(() => {
    if (!repositioning) return;
    const computeSlotAt = (clientX: number, clientY: number) => {
      let targetCol: FloatingSlotIndex | null = null;
      let targetRow: FloatingSlotIndex | null = null;
      const slotEls = layerRef.current?.querySelectorAll<HTMLElement>('[data-plus-slot]');
      if (slotEls && slotEls.length > 0) {
        let bestDist = Infinity;
        slotEls.forEach((el) => {
          const key = el.dataset.plusSlot;
          if (!key || occupiedSlotKeys.has(key)) return;
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          // Only highlight when pointer is directly on/right next to the "+" button (no premature green from afar)
          if (Math.abs(clientX - cx) <= 56 && Math.abs(clientY - cy) <= 46) {
            const dist = Math.hypot(clientX - cx, clientY - cy);
            if (dist < bestDist) {
              bestDist = dist;
              const [cStr, rStr] = key.split(':');
              targetCol = Number(cStr) as FloatingSlotIndex;
              targetRow = Number(rStr) as FloatingSlotIndex;
            }
          }
        });
      }
      return { targetCol, targetRow };
    };

    const onPointerMove = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - repositioning.startX, e.clientY - repositioning.startY);
      const active = repositioning.active || dist > 8;
      if (!active) return;
      dragPointerPosRef.current = { x: e.clientX, y: e.clientY };
      const { targetCol, targetRow } = computeSlotAt(e.clientX, e.clientY);
      setRepositioning((prev) =>
        prev
          ? {
              ...prev,
              active: true,
              pointerX: e.clientX,
              pointerY: e.clientY,
              targetCol,
              targetRow,
            }
          : null
      );
    };

    const onScrollUpdate = () => {
      if (!repositioning.active || !dragPointerPosRef.current) return;
      const { x, y } = dragPointerPosRef.current;
      const { targetCol, targetRow } = computeSlotAt(x, y);
      setRepositioning((prev) =>
        prev && (prev.targetCol !== targetCol || prev.targetRow !== targetRow)
          ? { ...prev, targetCol, targetRow }
          : prev
      );
    };

    const onPointerUp = () => {
      const wasActive = repositioning.active;
      if (
        wasActive &&
        repositioning.targetCol !== null &&
        repositioning.targetRow !== null
      ) {
        const exists = windows.some((w) => w.boardId === repositioning.boardId);
        if (exists) {
          onUpdateWindow(repositioning.boardId, {
            slotCol: repositioning.targetCol,
            slotRow: repositioning.targetRow,
          });
        } else {
          onDropBoardOnPlusSlot(
            repositioning.boardId,
            repositioning.targetCol,
            repositioning.targetRow
          );
        }
      }
      setRepositioning(null);
      onEndPointerBoardDrag?.(wasActive);
    };

    const scroller = getScrollContainer(layerRef.current);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('scroll', onScrollUpdate, { passive: true });
    scroller?.addEventListener('scroll', onScrollUpdate, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('scroll', onScrollUpdate);
      scroller?.removeEventListener('scroll', onScrollUpdate);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [repositioning, fullGridHeight, rowTops, onUpdateWindow, onDropBoardOnPlusSlot, onEndPointerBoardDrag, windows]);

  // Compute non-overlapping 3-column tracks for a given row so windows NEVER overlap each other or other locked slots
  const getRowLayout = (rowIdx: FloatingSlotIndex) => {
    const availW = Math.max(300, zoneWidth - PAD * 2 - COL_GAP * 2);
    const minColW = Math.min(MIN_W, Math.floor(availW / 3));
    const baseColW = Math.floor(availW / 3);
    const rowWins: [FloatingWindowState | null, FloatingWindowState | null, FloatingWindowState | null] = [
      null,
      null,
      null,
    ];
    for (const w of windows) {
      if (w.slotRow === rowIdx && !rowWins[w.slotCol]) {
        rowWins[w.slotCol] = w;
      }
    }

    const trackW: [number, number, number] = [
      rowWins[0] ? Math.max(minColW, rowWins[0].width) : baseColW,
      rowWins[1] ? Math.max(minColW, rowWins[1].width) : baseColW,
      rowWins[2] ? Math.max(minColW, rowWins[2].width) : baseColW,
    ];

    // Step 1: If sum exceeds availW, first shrink empty slots down to minColW (never below minColW so '+' slots stay clear)
    let overflow = trackW[0] + trackW[1] + trackW[2] - availW;
    if (overflow > 0) {
      const emptyCols = ([0, 1, 2] as FloatingSlotIndex[]).filter((c) => !rowWins[c]);
      const emptySlack = emptyCols.reduce<number>((s, c) => s + Math.max(0, trackW[c] - minColW), 0);
      if (emptySlack > 0) {
        const take = Math.min(overflow, emptySlack);
        for (const c of emptyCols) {
          const canGive = Math.max(0, trackW[c] - minColW);
          trackW[c] -= (canGive / emptySlack) * take;
        }
        overflow = trackW[0] + trackW[1] + trackW[2] - availW;
      }
    }

    // Step 2: If still overflowing, proportionally compress occupied columns down toward minColW
    if (overflow > 0) {
      const occCols = ([0, 1, 2] as FloatingSlotIndex[]).filter((c) => Boolean(rowWins[c]));
      const occSlack = occCols.reduce<number>((s, c) => s + Math.max(0, trackW[c] - minColW), 0);
      if (occSlack > 0) {
        const take = Math.min(overflow, occSlack);
        for (const c of occCols) {
          const canGive = Math.max(0, trackW[c] - minColW);
          trackW[c] -= (canGive / occSlack) * take;
        }
      }
    }

    // Step 3: If sum is under availW, distribute remaining slack so tracks tile the full row cleanly
    let slack = availW - (trackW[0] + trackW[1] + trackW[2]);
    if (slack > 0) {
      const underBase = ([0, 1, 2] as FloatingSlotIndex[]).filter((c) => trackW[c] < baseColW);
      const needTotal = underBase.reduce<number>((s, c) => s + (baseColW - trackW[c]), 0);
      if (needTotal > 0) {
        const give = Math.min(slack, needTotal);
        for (const c of underBase) {
          trackW[c] += ((baseColW - trackW[c]) / needTotal) * give;
        }
        slack = availW - (trackW[0] + trackW[1] + trackW[2]);
      }
      if (slack > 0) {
        trackW[0] += slack / 3;
        trackW[1] += slack / 3;
        trackW[2] += slack / 3;
      }
    }

    const roundedW: [number, number, number] = [
      Math.floor(trackW[0]),
      Math.floor(trackW[1]),
      Math.max(minColW, availW - Math.floor(trackW[0]) - Math.floor(trackW[1])),
    ];
    const trackLeft: [number, number, number] = [
      PAD,
      PAD + roundedW[0] + COL_GAP,
      PAD + roundedW[0] + COL_GAP + roundedW[1] + COL_GAP,
    ];

    return { availW, minColW, trackW: roundedW, trackLeft, rowWins };
  };

  // Handle 8-direction resizing: expanding into an adjacent slot shrinks that neighbor and caps at minColW (zero overlap!)
  useEffect(() => {
    if (!resizing) return;
    const onPointerMove = (e: PointerEvent) => {
      const dx = e.clientX - resizing.startX;
      const dy = e.clientY - resizing.startY;
      const availW = Math.max(300, zoneWidth - PAD * 2 - COL_GAP * 2);
      const minColW = Math.min(MIN_W, Math.floor(availW / 3));
      const patches: Record<string, Partial<FloatingWindowState>> = {};

      let nextW = resizing.origW;
      let nextH = resizing.origH;

      const draggingEast = resizing.dir.includes('e');
      const draggingWest = resizing.dir.includes('w');

      if (draggingEast || draggingWest) {
        const delta = draggingEast ? dx : -dx;
        // Determine which neighbor column can be squeezed by this drag edge
        let neighborCol: FloatingSlotIndex | null = null;
        if (resizing.slotCol === 0 && draggingEast) neighborCol = 1;
        else if (resizing.slotCol === 2 && draggingWest) neighborCol = 1;
        else if (resizing.slotCol === 1 && draggingWest) neighborCol = 0;
        else if (resizing.slotCol === 1 && draggingEast) neighborCol = 2;

        if (neighborCol !== null) {
          const myOrigTrack = resizing.origTrackW[resizing.slotCol];
          const neighborOrigTrack = resizing.origTrackW[neighborCol];
          const maxExpandIntoNeighbor = Math.max(0, neighborOrigTrack - minColW);
          const maxAllowedW = myOrigTrack + maxExpandIntoNeighbor;
          nextW = Math.min(maxAllowedW, Math.max(minColW, resizing.origW + delta));

          const encroach = Math.max(0, nextW - myOrigTrack);
          const neighborId = resizing.neighborIds[neighborCol];
          const neighborOrigWinW = resizing.origWinW[neighborCol];
          if (neighborId && neighborOrigWinW !== null) {
            const maxNeighborW = Math.max(minColW, neighborOrigTrack - encroach);
            const nextNeighborW = Math.min(neighborOrigWinW, maxNeighborW);
            patches[neighborId] = { width: Math.round(nextNeighborW) };
          }
        }
      }

      if (resizing.dir.includes('s')) {
        nextH = Math.min(MAX_H, Math.max(MIN_H, resizing.origH + dy));
      } else if (resizing.dir.includes('n')) {
        nextH = Math.min(MAX_H, Math.max(MIN_H, resizing.origH - dy));
      }

      patches[resizing.boardId] = {
        width: Math.round(nextW),
        height: Math.round(nextH),
      };
      onBatchUpdateWindows(patches);
    };

    const onPointerUp = () => setResizing(null);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [resizing, zoneWidth, onBatchUpdateWindows]);

  const getBoardMeta = (boardId: string) => {
    if (boardId === looseBoardId) {
      return {
        title: 'หน้าหลัก (นอกบอร์ด)',
        items: looseItems,
        isPrivate: false,
        isLoose: true,
        color: undefined as string | undefined,
      };
    }
    if (boardId === privateLooseBoardId) {
      return {
        title: 'พื้นที่ส่วนตัว (นอกบอร์ด)',
        items: privateUnlocked ? privateLooseItems : [],
        isPrivate: true,
        isLoose: true,
        color: undefined as string | undefined,
      };
    }
    const b = boards.find((item) => item.id === boardId);
    if (!b) return null;
    if (b.isPrivate && !privateUnlocked) return null;
    return {
      title: b.title,
      items: b.items,
      isPrivate: Boolean(b.isPrivate),
      isLoose: false,
      color: b.color,
    };
  };

  const getAnchoredPosition = (win: FloatingWindowState) => {
    const { minColW, trackW, trackLeft } = getRowLayout(win.slotRow);
    const colTrackW = trackW[win.slotCol];
    const colLeft = trackLeft[win.slotCol];
    const w = Math.min(colTrackW, Math.max(minColW, win.width));
    const h = Math.min(MAX_H, Math.max(MIN_H, win.height));

    const x =
      win.slotCol === 0
        ? colLeft
        : win.slotCol === 2
        ? colLeft + (colTrackW - w)
        : colLeft + Math.round((colTrackW - w) / 2);

    const y = rowTops[win.slotRow];

    return { x, y, w, h };
  };

  const startResize = (
    e: React.PointerEvent,
    win: FloatingWindowState,
    dir: ResizeDir
  ) => {
    e.stopPropagation();
    e.preventDefault();
    onFocusWindow(win.boardId);
    const { trackW, rowWins } = getRowLayout(win.slotRow);
    const { w, h } = getAnchoredPosition(win);
    setResizing({
      boardId: win.boardId,
      dir,
      slotCol: win.slotCol,
      slotRow: win.slotRow,
      startX: e.clientX,
      startY: e.clientY,
      origW: w,
      origH: h,
      origTrackW: trackW,
      origWinW: [
        rowWins[0] ? Math.min(trackW[0], rowWins[0].width) : null,
        rowWins[1] ? Math.min(trackW[1], rowWins[1].width) : null,
        rowWins[2] ? Math.min(trackW[2], rowWins[2].width) : null,
      ],
      neighborIds: [
        rowWins[0]?.boardId || null,
        rowWins[1]?.boardId || null,
        rowWins[2]?.boardId || null,
      ],
    });
  };

  const activeItemDrag = internalDrag || externalDraggingItem;
  const draggingBoardObj = repositioning?.active
    ? boards.find((b) => b.id === repositioning.boardId)
    : null;

  if (windows.length === 0 && !showingSlots) return null;

  return (
    <div
      ref={layerRef}
      className="pointer-events-none absolute inset-x-0 top-0 z-30"
      style={{ height: `${showingSlots ? fullGridHeight : Math.max(fullGridHeight, 360)}px` }}
    >
      {/* Floating drag pill following pointer/finger */}
      {repositioning?.active && draggingBoardObj && (
        <div
          style={{
            left: `${repositioning.pointerX + 14}px`,
            top: `${repositioning.pointerY + 14}px`,
          }}
          className="fixed z-[85] pointer-events-none select-none flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#16181f]/95 border border-emerald-400/50 text-zinc-100 text-xs font-semibold shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur-md"
        >
          <GripHorizontal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="max-w-[160px] truncate">{draggingBoardObj.title}</span>
        </div>
      )}

      {/* Locked 3×3 "+" Snap Overlay — STRICTLY inside "บอร์ดทั้งหมด", scrollable, hides occupied slots */}
      {showingSlots && (
        <div
          style={{
            top: `${HEADER_OFFSET}px`,
            height: `${fullGridHeight - HEADER_OFFSET - 12}px`,
          }}
          className="absolute inset-x-0 z-[46] pointer-events-none rounded-2xl border border-white/15 bg-black/25 backdrop-blur-[2px]"
          aria-label="ตำแหน่งวางกล่องลอย"
        >
          {([0, 1, 2] as FloatingSlotIndex[]).map((rowIdx) => (
            <div
              key={rowIdx}
              style={{
                top: `${rowTops[rowIdx] - HEADER_OFFSET}px`,
                height: `${rowMax[rowIdx]}px`,
              }}
              className="absolute inset-x-0 grid grid-cols-3 gap-3 px-3 place-items-center"
            >
              {([0, 1, 2] as FloatingSlotIndex[]).map((colIdx) => {
                const key = `${colIdx}:${rowIdx}`;
                if (occupiedSlotKeys.has(key)) {
                  return <div key={key} className="pointer-events-none" />;
                }
                const isHover =
                  hoverPlusKey === key ||
                  (repositioning?.active &&
                    repositioning.targetCol === colIdx &&
                    repositioning.targetRow === rowIdx);
                const label = SLOT_LABELS[key] || 'วางที่นี่';
                return (
                  <div
                    key={key}
                    data-plus-slot={key}
                    onDragOver={(e) => {
                      if (!draggingBoardId) return;
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = 'move';
                      setHoverPlusKey(key);
                    }}
                    onDragLeave={() => {
                      if (hoverPlusKey === key) setHoverPlusKey(null);
                    }}
                    onDrop={(e) => {
                      if (!draggingBoardId) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setHoverPlusKey(null);
                      onDropBoardOnPlusSlot(draggingBoardId, colIdx, rowIdx);
                    }}
                    className={`pointer-events-auto flex flex-col items-center justify-center rounded-2xl transition-all duration-150 ${
                      isHover
                        ? 'w-32 h-24 bg-emerald-500/25 border-2 border-emerald-400 shadow-[0_0_32px_rgba(16,185,129,0.35)] scale-105 backdrop-blur-md'
                        : 'w-20 h-20 bg-[#121318]/85 border-2 border-dashed border-white/35 hover:border-white/65 shadow-xl backdrop-blur-md'
                    }`}
                  >
                    <Plus
                      className={`transition-transform ${
                        isHover
                          ? 'w-8 h-8 text-emerald-300 stroke-[2.5]'
                          : 'w-7 h-7 text-zinc-200 stroke-[2.5]'
                      }`}
                    />
                    <span
                      className={`mt-1 text-[10px] font-semibold ${
                        isHover ? 'text-emerald-200' : 'text-zinc-400'
                      }`}
                    >
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {/* Slot-Locked Floating Windows — scrolls naturally with "บอร์ดทั้งหมด" */}
      {windows.map((win) => {
        const meta = getBoardMeta(win.boardId);
        if (!meta) return null;
        const { x, y, w, h } = getAnchoredPosition(win);
        const isDropHover =
          Boolean(activeItemDrag) &&
          activeItemDrag!.sourceBoardId !== win.boardId &&
          dropHoverBoardId === win.boardId;
        const isResizingThis = resizing?.boardId === win.boardId;
        const isRepositioningThis =
          repositioning?.active && repositioning.boardId === win.boardId;
        const slotLabel = SLOT_LABELS[`${win.slotCol}:${win.slotRow}`] || '';

        return (
          <div
            key={win.boardId}
            style={{
              left: `${x}px`,
              top: `${y}px`,
              width: `${w}px`,
              height: `${h}px`,
              zIndex: 32 + win.zOrder,
              borderColor:
                meta.color && !isDropHover ? `${meta.color}66` : undefined,
            }}
            onPointerDown={() => onFocusWindow(win.boardId)}
            onDragOver={(e) => {
              if (!activeItemDrag || activeItemDrag.sourceBoardId === win.boardId) return;
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = 'move';
              setDropHoverBoardId(win.boardId);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              if (dropHoverBoardId === win.boardId) setDropHoverBoardId(null);
            }}
            onDrop={(e) => {
              if (!activeItemDrag) return;
              e.preventDefault();
              e.stopPropagation();
              const { sourceBoardId, itemId } = activeItemDrag;
              setInternalDrag(null);
              setDropHoverBoardId(null);
              onClearExternalDrag();
              if (sourceBoardId !== win.boardId) {
                onMoveItem(sourceBoardId, itemId, win.boardId);
              }
            }}
            className={`pointer-events-auto absolute rounded-2xl bg-[#121318]/95 backdrop-blur-xl border shadow-[0_20px_50px_rgba(0,0,0,0.65)] flex flex-col overflow-hidden transition-opacity ${
              isRepositioningThis
                ? 'opacity-40 border-emerald-400/60 select-none'
                : isDropHover
                ? 'border-emerald-400 ring-2 ring-emerald-400/50'
                : isResizingThis
                ? 'border-white/40 select-none'
                : 'border-white/15'
            }`}
          >
            {/* 8-Direction Resize Handles (All 4 Edges + All 4 Corners — free size, locked slot!) */}
            <div
              onPointerDown={(e) => startResize(e, win, 'n')}
              className="absolute top-0 left-3 right-3 h-1.5 cursor-ns-resize z-30 touch-none"
            />
            <div
              onPointerDown={(e) => startResize(e, win, 's')}
              className="absolute bottom-0 left-3 right-3 h-2 cursor-ns-resize z-30 touch-none"
            />
            <div
              onPointerDown={(e) => startResize(e, win, 'w')}
              className="absolute top-3 bottom-3 left-0 w-2 cursor-ew-resize z-30 touch-none"
            />
            <div
              onPointerDown={(e) => startResize(e, win, 'e')}
              className="absolute top-3 bottom-3 right-0 w-2 cursor-ew-resize z-30 touch-none"
            />
            <div
              onPointerDown={(e) => startResize(e, win, 'nw')}
              className="absolute top-0 left-0 w-3.5 h-3.5 cursor-nwse-resize z-30 touch-none"
            />
            <div
              onPointerDown={(e) => startResize(e, win, 'ne')}
              className="absolute top-0 right-0 w-3.5 h-3.5 cursor-nesw-resize z-30 touch-none"
            />
            <div
              onPointerDown={(e) => startResize(e, win, 'sw')}
              className="absolute bottom-0 left-0 w-3.5 h-3.5 cursor-nesw-resize z-30 touch-none"
            />
            <div
              onPointerDown={(e) => startResize(e, win, 'se')}
              title="ลากขอบหรือมุมใดก็ได้เพื่อปรับขนาด"
              className="absolute bottom-0 right-0 w-5 h-5 cursor-nwse-resize z-30 touch-none flex items-end justify-end p-1"
            >
              <svg
                viewBox="0 0 12 12"
                className="w-2.5 h-2.5 text-zinc-500"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              >
                <path d="M10 3L3 10" />
                <path d="M10 7.5L7.5 10" />
              </svg>
            </div>

            {/* Drop Overlay */}
            {isDropHover && (
              <div className="pointer-events-none absolute inset-0 z-20 bg-emerald-950/50 backdrop-blur-[2px] flex items-center justify-center p-3">
                <span className="px-3 py-1.5 rounded-full bg-emerald-500 text-zinc-950 text-[11.5px] font-bold shadow-xl">
                  ปล่อยเพื่อย้ายมาที่ "{meta.title}"
                </span>
              </div>
            )}

            {/* Title Bar — Drag to move to another empty "+" slot! */}
            <div
              onPointerDown={(e) => {
                const target = e.target as HTMLElement | null;
                if (target?.closest('button')) return;
                e.preventDefault();
                onFocusWindow(win.boardId);
                setRepositioning({
                  boardId: win.boardId,
                  startX: e.clientX,
                  startY: e.clientY,
                  active: false,
                  pointerX: e.clientX,
                  pointerY: e.clientY,
                  targetCol: win.slotCol,
                  targetRow: win.slotRow,
                });
              }}
              title="ลากแถบหัวเพื่อย้ายไปยังจุด + ตำแหน่งอื่น"
              className="px-2.5 py-1.5 border-b border-white/10 bg-[#16181F] flex items-center justify-between gap-1.5 cursor-grab active:cursor-grabbing select-none shrink-0 touch-none"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <GripHorizontal className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                {meta.isPrivate ? (
                  <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                ) : meta.isLoose ? (
                  <Home className="w-3 h-3 text-sky-300 shrink-0" />
                ) : meta.color ? (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: meta.color }}
                  />
                ) : (
                  <FolderOpen className="w-3 h-3 text-zinc-400 shrink-0" />
                )}
                <span className="text-[12.5px] font-bold text-white truncate">
                  {meta.title}
                </span>
                <span className="text-[10.5px] text-zinc-400 tabular-nums shrink-0">
                  ({meta.items.length})
                </span>
                {slotLabel && (
                  <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded bg-white/[0.06] text-[9.5px] text-zinc-400 shrink-0">
                    {slotLabel}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateWindow(win.boardId, {
                      viewMode: win.viewMode === 'grid' ? 'list' : 'grid',
                    })
                  }
                  title={win.viewMode === 'grid' ? 'สลับเป็นรายการย่อ' : 'สลับเป็นการ์ดรูปภาพ'}
                  className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                >
                  {win.viewMode === 'grid' ? (
                    <List className="w-3.5 h-3.5" />
                  ) : (
                    <LayoutGrid className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onAddItem(win.boardId)}
                  title={`เพิ่มรายการลงใน "${meta.title}"`}
                  className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onCloseWindow(win.boardId)}
                  title="ปิดกล่องลอยนี้"
                  aria-label={`ปิดกล่องลอย ${meta.title}`}
                  className="p-1 rounded-lg text-zinc-400 hover:text-rose-300 hover:bg-rose-500/15 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Window Body — Compact File Cards */}
            <div className="flex-1 min-h-0 overflow-y-auto p-2">
              {meta.items.length === 0 ? (
                <div className="h-full min-h-[100px] rounded-xl border border-dashed border-white/10 flex flex-col items-center justify-center text-center p-3 text-zinc-500 gap-1">
                  <p className="text-[11.5px] text-zinc-400">ยังไม่มีรายการในบอร์ดนี้</p>
                  <p className="text-[10.5px]">ลากการ์ดจากกล่องอื่นมาปล่อยที่นี่ได้เลย</p>
                </div>
              ) : win.viewMode === 'grid' ? (
                <div
                  className="grid gap-1.5"
                  style={{
                    gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))',
                  }}
                >
                  {meta.items.map((item) => (
                    <div
                      key={item.id}
                      draggable
                      onDragStart={(e) => {
                        const payload = { itemId: item.id, sourceBoardId: win.boardId };
                        setInternalDrag(payload);
                        onStartFloatingItemDrag?.(payload);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/pinora-floating-item', item.id);
                        e.dataTransfer.setData(
                          'application/x-pinora-floating-item',
                          JSON.stringify(payload)
                        );
                      }}
                      onDragEnd={() => {
                        setInternalDrag(null);
                        setDropHoverBoardId(null);
                        onEndFloatingItemDrag?.();
                      }}
                      className="group rounded-lg bg-[#14161D] border border-white/10 hover:border-white/25 overflow-hidden flex flex-col cursor-grab active:cursor-grabbing transition-all"
                    >
                      <div
                        onClick={() => onOpenViewer(item, meta.items)}
                        className="relative h-[62px] w-full bg-white/[0.04] overflow-hidden flex items-center justify-center cursor-pointer"
                      >
                        {item.thumbnail ? (
                          <SmartThumb
                            src={item.thumbnail}
                            referer={item.mediaReferer || item.url}
                            alt={item.title}
                            className="w-full h-full object-cover"
                            fallback={
                              item.type === 'video' ? (
                                <Film className="w-4 h-4 text-zinc-500" />
                              ) : item.type === 'image' ? (
                                <ImageIcon className="w-4 h-4 text-zinc-500" />
                              ) : (
                                <Link2 className="w-4 h-4 text-zinc-500" />
                              )
                            }
                          />
                        ) : item.type === 'note' ? (
                          <StickyNote className="w-4 h-4 text-amber-400/80" />
                        ) : item.type === 'video' ? (
                          <Film className="w-4 h-4 text-purple-400/80" />
                        ) : item.type === 'file' ? (
                          <FileText className="w-4 h-4 text-sky-400/80" />
                        ) : (
                          <Link2 className="w-4 h-4 text-zinc-400" />
                        )}
                        {item.type === 'video' && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                            <span className="w-6 h-6 rounded-full bg-black/65 border border-white/20 flex items-center justify-center">
                              <Play className="w-2.5 h-2.5 text-white fill-white ml-0.5" />
                            </span>
                          </span>
                        )}
                        {item.mediaItems && item.mediaItems.length > 1 && (
                          <span className="absolute top-1 right-1 px-1 py-0.5 rounded bg-black/75 text-[9px] font-bold text-white inline-flex items-center gap-0.5 leading-none">
                            <Layers className="w-2 h-2" />
                            {item.mediaItems.length}
                          </span>
                        )}
                      </div>
                      <div className="px-1.5 py-1 flex items-center justify-between gap-1">
                        <div
                          className="min-w-0 flex-1 cursor-pointer"
                          onClick={() => onOpenViewer(item, meta.items)}
                        >
                          <p className="text-[10.5px] font-medium text-zinc-100 truncate leading-tight">
                            {item.title}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenEdit(win.boardId, item);
                          }}
                          title="แก้ไข / ย้าย"
                          className="p-0.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                        >
                          <Pencil className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-1">
                  {meta.items.map((item) => (
                    <div
                      key={item.id}
                      draggable
                      onDragStart={(e) => {
                        const payload = { itemId: item.id, sourceBoardId: win.boardId };
                        setInternalDrag(payload);
                        onStartFloatingItemDrag?.(payload);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/pinora-floating-item', item.id);
                        e.dataTransfer.setData(
                          'application/x-pinora-floating-item',
                          JSON.stringify(payload)
                        );
                      }}
                      onDragEnd={() => {
                        setInternalDrag(null);
                        setDropHoverBoardId(null);
                        onEndFloatingItemDrag?.();
                      }}
                      className="rounded-lg bg-[#14161D] border border-white/10 hover:border-white/25 p-1.5 flex items-center gap-1.5 cursor-grab active:cursor-grabbing transition-all"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenViewer(item, meta.items)}
                        className="relative w-9 h-7 rounded-md overflow-hidden bg-white/[0.06] shrink-0 flex items-center justify-center text-zinc-400"
                      >
                        {item.thumbnail ? (
                          <SmartThumb
                            src={item.thumbnail}
                            referer={item.mediaReferer || item.url}
                            alt={item.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <div
                        className="min-w-0 flex-1 cursor-pointer"
                        onClick={() => onOpenViewer(item, meta.items)}
                      >
                        <p className="text-[11px] font-medium text-zinc-100 truncate">
                          {item.title}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenViewer(item, meta.items);
                        }}
                        title="เปิดดู"
                        className="p-0.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 shrink-0"
                      >
                        <Maximize2 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenEdit(win.boardId, item);
                        }}
                        title="แก้ไข / ย้าย"
                        className="p-0.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 shrink-0"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
