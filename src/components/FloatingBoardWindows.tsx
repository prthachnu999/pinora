import React, { useEffect, useState } from 'react';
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

export interface ZoneRect {
  left: number;
  top: number;
  width: number;
  height: number;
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
  /** Bounds of the "บอร์ดทั้งหมด" zone (the red box area) */
  zoneRect: ZoneRect | null;
  /** True when user drags a board card to the edge to reveal "+" slots */
  showPlusOverlay: boolean;
  draggingBoardId: string | null;
  externalDraggingItem: { itemId: string; sourceBoardId: string } | null;
  onDropBoardOnPlusSlot: (
    boardId: string,
    slotCol: FloatingSlotIndex,
    slotRow: FloatingSlotIndex
  ) => void;
  onUpdateWindow: (boardId: string, patch: Partial<FloatingWindowState>) => void;
  onFocusWindow: (boardId: string) => void;
  onCloseWindow: (boardId: string) => void;
  onMoveItem: (sourceBoardId: string, itemId: string, targetBoardId: string) => void;
  onClearExternalDrag: () => void;
  onOpenViewer: (item: SavedItem, list: SavedItem[]) => void;
  onOpenEdit: (boardId: string, item: SavedItem) => void;
  onAddItem: (boardId: string) => void;
}

const MIN_W = 280;
const MIN_H = 220;
const PAD = 10;

export const FloatingBoardWindows: React.FC<FloatingBoardWindowsProps> = ({
  windows,
  boards,
  looseBoardId,
  privateLooseBoardId,
  looseItems,
  privateLooseItems,
  privateUnlocked,
  zoneRect,
  showPlusOverlay,
  draggingBoardId,
  externalDraggingItem,
  onDropBoardOnPlusSlot,
  onUpdateWindow,
  onFocusWindow,
  onCloseWindow,
  onMoveItem,
  onClearExternalDrag,
  onOpenViewer,
  onOpenEdit,
  onAddItem,
}) => {
  const [hoverPlusKey, setHoverPlusKey] = useState<string | null>(null);
  const [internalDrag, setInternalDrag] = useState<{
    itemId: string;
    sourceBoardId: string;
  } | null>(null);
  const [dropHoverBoardId, setDropHoverBoardId] = useState<string | null>(null);

  // Repositioning an already-open floating window between the 9 locked "+" slots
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

  // 8-direction resizing while staying anchored to the locked slot
  const [resizing, setResizing] = useState<{
    boardId: string;
    dir: ResizeDir;
    slotCol: FloatingSlotIndex;
    slotRow: FloatingSlotIndex;
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);

  // Compute clamped zone bounds inside viewport (strictly inside the "บอร์ดทั้งหมด" red box)
  const effectiveZone: ZoneRect = (() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    if (!zoneRect || zoneRect.width < 200) {
      return { left: 16, top: 84, width: Math.max(300, vw - 32), height: Math.max(300, vh - 100) };
    }
    const clampedTop = Math.max(68, Math.min(zoneRect.top, vh - 260));
    const clampedBottom = Math.min(vh - 12, Math.max(clampedTop + 260, zoneRect.top + zoneRect.height));
    const clampedLeft = Math.max(8, zoneRect.left);
    const clampedRight = Math.min(vw - 8, zoneRect.left + zoneRect.width);
    return {
      left: clampedLeft,
      top: clampedTop,
      width: Math.max(300, clampedRight - clampedLeft),
      height: Math.max(260, clampedBottom - clampedTop),
    };
  })();

  useEffect(() => {
    if (!showPlusOverlay) setHoverPlusKey(null);
  }, [showPlusOverlay]);

  // Handle pointer dragging of a floating window title bar -> snap ONLY to the 9 predefined "+" slots
  useEffect(() => {
    if (!repositioning) return;
    const onPointerMove = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - repositioning.startX, e.clientY - repositioning.startY);
      const active = repositioning.active || dist > 6;
      if (!active) return;

      // Determine which of the 3x3 slots inside effectiveZone the pointer is over
      let targetCol: FloatingSlotIndex | null = null;
      let targetRow: FloatingSlotIndex | null = null;
      if (
        e.clientX >= effectiveZone.left &&
        e.clientX <= effectiveZone.left + effectiveZone.width &&
        e.clientY >= effectiveZone.top &&
        e.clientY <= effectiveZone.top + effectiveZone.height
      ) {
        const relX = (e.clientX - effectiveZone.left) / effectiveZone.width;
        const relY = (e.clientY - effectiveZone.top) / effectiveZone.height;
        targetCol = (relX < 1 / 3 ? 0 : relX < 2 / 3 ? 1 : 2) as FloatingSlotIndex;
        targetRow = (relY < 1 / 3 ? 0 : relY < 2 / 3 ? 1 : 2) as FloatingSlotIndex;
      }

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

    const onPointerUp = () => {
      if (
        repositioning.active &&
        repositioning.targetCol !== null &&
        repositioning.targetRow !== null
      ) {
        onUpdateWindow(repositioning.boardId, {
          slotCol: repositioning.targetCol,
          slotRow: repositioning.targetRow,
        });
      }
      setRepositioning(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [repositioning, effectiveZone, onUpdateWindow]);

  // Handle 8-direction resizing while staying anchored to the locked slot
  useEffect(() => {
    if (!resizing) return;
    const onPointerMove = (e: PointerEvent) => {
      const dx = e.clientX - resizing.startX;
      const dy = e.clientY - resizing.startY;
      const maxW = Math.max(MIN_W, effectiveZone.width - PAD * 2);
      const maxH = Math.max(MIN_H, effectiveZone.height - PAD * 2);

      let nextW = resizing.origW;
      let nextH = resizing.origH;
      const colFactor = resizing.slotCol === 1 ? 2 : 1;
      const rowFactor = resizing.slotRow === 1 ? 2 : 1;

      if (resizing.dir.includes('e')) {
        nextW = Math.min(maxW, Math.max(MIN_W, resizing.origW + dx * colFactor));
      } else if (resizing.dir.includes('w')) {
        nextW = Math.min(maxW, Math.max(MIN_W, resizing.origW - dx * colFactor));
      }

      if (resizing.dir.includes('s')) {
        nextH = Math.min(maxH, Math.max(MIN_H, resizing.origH + dy * rowFactor));
      } else if (resizing.dir.includes('n')) {
        nextH = Math.min(maxH, Math.max(MIN_H, resizing.origH - dy * rowFactor));
      }

      onUpdateWindow(resizing.boardId, {
        width: Math.round(nextW),
        height: Math.round(nextH),
      });
    };

    const onPointerUp = () => setResizing(null);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [resizing, effectiveZone, onUpdateWindow]);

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
    const maxW = Math.max(MIN_W, effectiveZone.width - PAD * 2);
    const maxH = Math.max(MIN_H, effectiveZone.height - PAD * 2);
    const w = Math.min(maxW, Math.max(MIN_W, win.width));
    const h = Math.min(maxH, Math.max(MIN_H, win.height));

    const x =
      win.slotCol === 0
        ? effectiveZone.left + PAD
        : win.slotCol === 2
        ? effectiveZone.left + effectiveZone.width - w - PAD
        : effectiveZone.left + Math.round((effectiveZone.width - w) / 2);

    const y =
      win.slotRow === 0
        ? effectiveZone.top + PAD
        : win.slotRow === 2
        ? effectiveZone.top + effectiveZone.height - h - PAD
        : effectiveZone.top + Math.round((effectiveZone.height - h) / 2);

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
    });
  };

  const activeItemDrag = internalDrag || externalDraggingItem;
  const showingSlots =
    (showPlusOverlay && Boolean(draggingBoardId)) || Boolean(repositioning?.active);

  if (windows.length === 0 && !showingSlots) return null;

  return (
    <>
      {/* Locked 3×3 "+" Snap Overlay — STRICTLY inside the "บอร์ดทั้งหมด" zone! */}
      {showingSlots && (
        <div
          style={{
            left: `${effectiveZone.left}px`,
            top: `${effectiveZone.top}px`,
            width: `${effectiveZone.width}px`,
            height: `${effectiveZone.height}px`,
          }}
          className="fixed z-[46] pointer-events-none grid grid-cols-3 grid-rows-3 gap-3 p-3 place-items-center rounded-2xl border border-white/15 bg-black/25 backdrop-blur-[2px]"
          aria-label="ตำแหน่งวางกล่องลอย"
        >
          {([0, 1, 2] as FloatingSlotIndex[]).map((rowIdx) =>
            ([0, 1, 2] as FloatingSlotIndex[]).map((colIdx) => {
              const key = `${colIdx}:${rowIdx}`;
              const isHover =
                hoverPlusKey === key ||
                (repositioning?.active &&
                  repositioning.targetCol === colIdx &&
                  repositioning.targetRow === rowIdx);
              const label = SLOT_LABELS[key] || 'วางที่นี่';
              return (
                <div
                  key={key}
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
                      ? 'w-36 h-28 bg-emerald-500/25 border-2 border-emerald-400 shadow-[0_0_32px_rgba(16,185,129,0.35)] scale-105 backdrop-blur-md'
                      : 'w-20 h-20 bg-[#121318]/85 border-2 border-dashed border-white/35 hover:border-white/65 shadow-xl backdrop-blur-md'
                  }`}
                >
                  <Plus
                    className={`transition-transform ${
                      isHover
                        ? 'w-9 h-9 text-emerald-300 stroke-[2.5]'
                        : 'w-8 h-8 text-zinc-200 stroke-[2.5]'
                    }`}
                  />
                  <span
                    className={`mt-1 text-[10.5px] font-semibold ${
                      isHover ? 'text-emerald-200' : 'text-zinc-400'
                    }`}
                  >
                    {label}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Slot-Locked Floating Windows Layer (pointer-events-none so the page behind scrolls freely!) */}
      <div className="fixed inset-0 z-40 pointer-events-none overflow-hidden">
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
                zIndex: 40 + win.zOrder,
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
              className={`pointer-events-auto fixed rounded-2xl bg-[#121318]/95 backdrop-blur-xl border shadow-[0_24px_60px_rgba(0,0,0,0.65)] flex flex-col overflow-hidden transition-opacity ${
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
                <div className="pointer-events-none absolute inset-0 z-20 bg-emerald-950/50 backdrop-blur-[2px] flex items-center justify-center p-4">
                  <span className="px-4 py-2 rounded-full bg-emerald-500 text-zinc-950 text-[12px] font-bold shadow-xl">
                    ปล่อยเพื่อย้ายมาที่ "{meta.title}"
                  </span>
                </div>
              )}

              {/* Title Bar — Drag to move to another locked "+" slot! */}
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
                className="px-3 py-2 border-b border-white/10 bg-[#16181F] flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing select-none shrink-0 touch-none"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <GripHorizontal className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  {meta.isPrivate ? (
                    <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  ) : meta.isLoose ? (
                    <Home className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  ) : meta.color ? (
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: meta.color }}
                    />
                  ) : (
                    <FolderOpen className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  )}
                  <span className="text-[13px] font-bold text-white truncate">
                    {meta.title}
                  </span>
                  <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">
                    ({meta.items.length})
                  </span>
                  {slotLabel && (
                    <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded-md bg-white/[0.06] text-[10px] text-zinc-400 shrink-0">
                      {slotLabel}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateWindow(win.boardId, {
                        viewMode: win.viewMode === 'grid' ? 'list' : 'grid',
                      })
                    }
                    title={win.viewMode === 'grid' ? 'สลับเป็นรายการย่อ' : 'สลับเป็นการ์ดรูปภาพ'}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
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
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onCloseWindow(win.boardId)}
                    title="ปิดกล่องลอยนี้"
                    aria-label={`ปิดกล่องลอย ${meta.title}`}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-300 hover:bg-rose-500/15 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Window Body */}
              <div className="flex-1 min-h-0 overflow-y-auto p-2.5">
                {meta.items.length === 0 ? (
                  <div className="h-full min-h-[120px] rounded-xl border border-dashed border-white/10 flex flex-col items-center justify-center text-center p-4 text-zinc-500 gap-1">
                    <p className="text-[12px] text-zinc-400">ยังไม่มีรายการในบอร์ดนี้</p>
                    <p className="text-[11px]">ลากการ์ดจากกล่องอื่นมาปล่อยที่นี่ได้เลย</p>
                  </div>
                ) : win.viewMode === 'grid' ? (
                  <div
                    className="grid gap-2"
                    style={{
                      gridTemplateColumns: `repeat(${
                        w >= 680 ? 3 : w >= 380 ? 2 : 1
                      }, minmax(0, 1fr))`,
                    }}
                  >
                    {meta.items.map((item) => (
                      <div
                        key={item.id}
                        draggable
                        onDragStart={(e) => {
                          setInternalDrag({ itemId: item.id, sourceBoardId: win.boardId });
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/pinora-floating-item', item.id);
                        }}
                        onDragEnd={() => {
                          setInternalDrag(null);
                          setDropHoverBoardId(null);
                        }}
                        className="group rounded-xl bg-[#14161D] border border-white/10 hover:border-white/25 overflow-hidden flex flex-col cursor-grab active:cursor-grabbing transition-all"
                      >
                        <div
                          onClick={() => onOpenViewer(item, meta.items)}
                          className="relative aspect-[16/10] w-full bg-white/[0.04] overflow-hidden flex items-center justify-center cursor-pointer"
                        >
                          {item.thumbnail ? (
                            <SmartThumb
                              src={item.thumbnail}
                              referer={item.mediaReferer || item.url}
                              alt={item.title}
                              className="w-full h-full object-cover"
                              fallback={
                                item.type === 'video' ? (
                                  <Film className="w-5 h-5 text-zinc-500" />
                                ) : item.type === 'image' ? (
                                  <ImageIcon className="w-5 h-5 text-zinc-500" />
                                ) : (
                                  <Link2 className="w-5 h-5 text-zinc-500" />
                                )
                              }
                            />
                          ) : item.type === 'note' ? (
                            <StickyNote className="w-5 h-5 text-amber-400/80" />
                          ) : item.type === 'video' ? (
                            <Film className="w-5 h-5 text-purple-400/80" />
                          ) : item.type === 'file' ? (
                            <FileText className="w-5 h-5 text-sky-400/80" />
                          ) : (
                            <Link2 className="w-5 h-5 text-zinc-400" />
                          )}
                          {item.type === 'video' && (
                            <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                              <span className="w-8 h-8 rounded-full bg-black/65 border border-white/20 flex items-center justify-center">
                                <Play className="w-3.5 h-3.5 text-white fill-white ml-0.5" />
                              </span>
                            </span>
                          )}
                          {item.mediaItems && item.mediaItems.length > 1 && (
                            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-bold text-white inline-flex items-center gap-0.5">
                              <Layers className="w-2.5 h-2.5" />
                              {item.mediaItems.length}
                            </span>
                          )}
                        </div>
                        <div className="p-2 flex items-center justify-between gap-1.5">
                          <div
                            className="min-w-0 flex-1 cursor-pointer"
                            onClick={() => onOpenViewer(item, meta.items)}
                          >
                            <p className="text-[11.5px] font-semibold text-zinc-100 truncate">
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
                            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {meta.items.map((item) => (
                      <div
                        key={item.id}
                        draggable
                        onDragStart={(e) => {
                          setInternalDrag({ itemId: item.id, sourceBoardId: win.boardId });
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/pinora-floating-item', item.id);
                        }}
                        onDragEnd={() => {
                          setInternalDrag(null);
                          setDropHoverBoardId(null);
                        }}
                        className="rounded-xl bg-[#14161D] border border-white/10 hover:border-white/25 p-2 flex items-center gap-2 cursor-grab active:cursor-grabbing transition-all"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenViewer(item, meta.items)}
                          className="relative w-12 h-10 rounded-lg overflow-hidden bg-white/[0.06] shrink-0 flex items-center justify-center text-zinc-400"
                        >
                          {item.thumbnail ? (
                            <SmartThumb
                              src={item.thumbnail}
                              referer={item.mediaReferer || item.url}
                              alt={item.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Link2 className="w-4 h-4" />
                          )}
                        </button>
                        <div
                          className="min-w-0 flex-1 cursor-pointer"
                          onClick={() => onOpenViewer(item, meta.items)}
                        >
                          <p className="text-[12px] font-semibold text-zinc-100 truncate">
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
                          className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 shrink-0"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenEdit(win.boardId, item);
                          }}
                          title="แก้ไข / ย้าย"
                          className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5" />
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
    </>
  );
};
