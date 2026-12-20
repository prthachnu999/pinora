import React, { useEffect, useState } from 'react';
import {
  FileText,
  Film,
  FolderOpen,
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

export interface FloatingWindowState {
  boardId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zOrder: number;
  viewMode: 'grid' | 'list';
}

type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export interface FloatingBoardWindowsProps {
  windows: FloatingWindowState[];
  boards: Board[];
  looseBoardId: string;
  privateLooseBoardId: string;
  looseItems: SavedItem[];
  privateLooseItems: SavedItem[];
  privateUnlocked: boolean;
  /** True when user drags a board card to the screen edge to reveal floating "+" drop anchors */
  showPlusOverlay: boolean;
  draggingBoardId: string | null;
  /** External item being dragged from Home loose items */
  externalDraggingItem: { itemId: string; sourceBoardId: string } | null;
  onDropBoardOnPlusSlot: (boardId: string, colIdx: number, rowIdx: number) => void;
  onUpdateWindow: (boardId: string, patch: Partial<FloatingWindowState>) => void;
  onFocusWindow: (boardId: string) => void;
  onCloseWindow: (boardId: string) => void;
  onMoveItem: (sourceBoardId: string, itemId: string, targetBoardId: string) => void;
  onClearExternalDrag: () => void;
  onOpenViewer: (item: SavedItem, list: SavedItem[]) => void;
  onOpenEdit: (boardId: string, item: SavedItem) => void;
  onAddItem: (boardId: string) => void;
}

const MIN_W = 290;
const MIN_H = 230;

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

  const [interaction, setInteraction] = useState<
    | {
        mode: 'move';
        boardId: string;
        startX: number;
        startY: number;
        origX: number;
        origY: number;
        origW: number;
        origH: number;
      }
    | {
        mode: 'resize';
        boardId: string;
        dir: ResizeDir;
        startX: number;
        startY: number;
        origX: number;
        origY: number;
        origW: number;
        origH: number;
      }
    | null
  >(null);

  useEffect(() => {
    if (!showPlusOverlay) setHoverPlusKey(null);
  }, [showPlusOverlay]);

  useEffect(() => {
    if (!interaction) return;
    const onPointerMove = (e: PointerEvent) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const dx = e.clientX - interaction.startX;
      const dy = e.clientY - interaction.startY;

      if (interaction.mode === 'move') {
        const nextX = Math.min(Math.max(-interaction.origW + 100, interaction.origX + dx), vw - 100);
        const nextY = Math.min(Math.max(8, interaction.origY + dy), vh - 56);
        onUpdateWindow(interaction.boardId, { x: nextX, y: nextY });
        return;
      }

      // 8-direction resize
      let { origX: x, origY: y, origW: w, origH: h } = interaction;
      const dir = interaction.dir;

      if (dir.includes('e')) {
        w = Math.min(vw - x - 8, Math.max(MIN_W, interaction.origW + dx));
      }
      if (dir.includes('s')) {
        h = Math.min(vh - y - 8, Math.max(MIN_H, interaction.origH + dy));
      }
      if (dir.includes('w')) {
        const maxLeftShift = interaction.origW - MIN_W;
        const clampedDx = Math.min(maxLeftShift, Math.max(-interaction.origX + 8, dx));
        x = interaction.origX + clampedDx;
        w = interaction.origW - clampedDx;
      }
      if (dir.includes('n')) {
        const maxTopShift = interaction.origH - MIN_H;
        const clampedDy = Math.min(maxTopShift, Math.max(-interaction.origY + 8, dy));
        y = interaction.origY + clampedDy;
        h = interaction.origH - clampedDy;
      }

      onUpdateWindow(interaction.boardId, { x, y, width: w, height: h });
    };

    const onPointerUp = () => setInteraction(null);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [interaction, onUpdateWindow]);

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

  const activeItemDrag = internalDrag || externalDraggingItem;

  const snapWindow = (win: FloatingWindowState, preset: 'left' | 'right' | 'full') => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 16;
    const topPad = 68;
    const availW = vw - pad * 2;
    const availH = vh - topPad - pad;
    if (preset === 'left') {
      onUpdateWindow(win.boardId, {
        x: pad,
        y: topPad,
        width: Math.max(MIN_W, Math.floor(availW / 2) - 6),
        height: Math.max(MIN_H, availH),
      });
    } else if (preset === 'right') {
      const w = Math.max(MIN_W, Math.floor(availW / 2) - 6);
      onUpdateWindow(win.boardId, {
        x: vw - pad - w,
        y: topPad,
        width: w,
        height: Math.max(MIN_H, availH),
      });
    } else {
      onUpdateWindow(win.boardId, {
        x: pad,
        y: topPad,
        width: Math.max(MIN_W, availW),
        height: Math.max(MIN_H, availH),
      });
    }
  };

  const startResize = (
    e: React.PointerEvent,
    win: FloatingWindowState,
    dir: ResizeDir
  ) => {
    e.stopPropagation();
    e.preventDefault();
    onFocusWindow(win.boardId);
    setInteraction({
      mode: 'resize',
      boardId: win.boardId,
      dir,
      startX: e.clientX,
      startY: e.clientY,
      origX: win.x,
      origY: win.y,
      origW: win.width,
      origH: win.height,
    });
  };

  if (windows.length === 0 && !showPlusOverlay) return null;

  return (
    <>
      {/* Floating "+" Snap Overlay (appears ONLY when dragging a board to the edge — never shifts page behind!) */}
      {showPlusOverlay && draggingBoardId && (
        <div
          className="fixed inset-x-4 sm:inset-x-10 top-[max(4.5rem,env(safe-area-inset-top))] bottom-6 z-[45] pointer-events-none grid grid-cols-3 grid-rows-3 gap-4 place-items-center"
          aria-label="ตำแหน่งวางกล่องลอย"
        >
          {[0, 1, 2].map((rowIdx) =>
            [0, 1, 2].map((colIdx) => {
              const key = `${colIdx}:${rowIdx}`;
              const isHover = hoverPlusKey === key;
              return (
                <div
                  key={key}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                    setHoverPlusKey(key);
                  }}
                  onDragLeave={() => {
                    if (hoverPlusKey === key) setHoverPlusKey(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setHoverPlusKey(null);
                    onDropBoardOnPlusSlot(draggingBoardId, colIdx, rowIdx);
                  }}
                  className={`pointer-events-auto flex flex-col items-center justify-center rounded-3xl transition-all duration-150 ${
                    isHover
                      ? 'w-44 h-36 bg-emerald-500/20 border-2 border-emerald-400 shadow-[0_0_36px_rgba(16,185,129,0.35)] scale-105 backdrop-blur-md'
                      : 'w-20 h-20 bg-[#121318]/80 border-2 border-dashed border-white/30 hover:border-white/60 shadow-2xl backdrop-blur-md'
                  }`}
                >
                  <Plus
                    className={`transition-transform ${
                      isHover
                        ? 'w-10 h-10 text-emerald-300 stroke-[2.5]'
                        : 'w-9 h-9 text-zinc-200 stroke-[2.5]'
                    }`}
                  />
                  {isHover && (
                    <span className="mt-1.5 text-[11.5px] font-bold text-emerald-200">
                      ปล่อยเพื่อเปิดกล่องลอย
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Floating Windows Layer (pointer-events-none so the page behind scrolls freely!) */}
      <div className="fixed inset-0 z-40 pointer-events-none overflow-hidden">
        {windows.map((win) => {
          const meta = getBoardMeta(win.boardId);
          if (!meta) return null;
          const isDropHover =
            Boolean(activeItemDrag) &&
            activeItemDrag!.sourceBoardId !== win.boardId &&
            dropHoverBoardId === win.boardId;
          const isInteracting = interaction?.boardId === win.boardId;

          return (
            <div
              key={win.boardId}
              style={{
                left: `${win.x}px`,
                top: `${win.y}px`,
                width: `${win.width}px`,
                height: `${win.height}px`,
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
              className={`pointer-events-auto fixed rounded-2xl bg-[#121318]/95 backdrop-blur-xl border shadow-[0_24px_60px_rgba(0,0,0,0.65)] flex flex-col overflow-hidden ${
                isDropHover
                  ? 'border-emerald-400 ring-2 ring-emerald-400/50'
                  : isInteracting
                  ? 'border-white/35 select-none'
                  : 'border-white/15'
              }`}
            >
              {/* 8-Direction Resize Handles (All 4 Edges + All 4 Corners) */}
              {/* Top Edge */}
              <div
                onPointerDown={(e) => startResize(e, win, 'n')}
                className="absolute top-0 left-3 right-3 h-1.5 cursor-ns-resize z-30 touch-none"
              />
              {/* Bottom Edge */}
              <div
                onPointerDown={(e) => startResize(e, win, 's')}
                className="absolute bottom-0 left-3 right-3 h-2 cursor-ns-resize z-30 touch-none"
              />
              {/* Left Edge */}
              <div
                onPointerDown={(e) => startResize(e, win, 'w')}
                className="absolute top-3 bottom-3 left-0 w-2 cursor-ew-resize z-30 touch-none"
              />
              {/* Right Edge */}
              <div
                onPointerDown={(e) => startResize(e, win, 'e')}
                className="absolute top-3 bottom-3 right-0 w-2 cursor-ew-resize z-30 touch-none"
              />
              {/* Top-Left Corner */}
              <div
                onPointerDown={(e) => startResize(e, win, 'nw')}
                className="absolute top-0 left-0 w-3.5 h-3.5 cursor-nwse-resize z-30 touch-none"
              />
              {/* Top-Right Corner */}
              <div
                onPointerDown={(e) => startResize(e, win, 'ne')}
                className="absolute top-0 right-0 w-3.5 h-3.5 cursor-nesw-resize z-30 touch-none"
              />
              {/* Bottom-Left Corner */}
              <div
                onPointerDown={(e) => startResize(e, win, 'sw')}
                className="absolute bottom-0 left-0 w-3.5 h-3.5 cursor-nesw-resize z-30 touch-none"
              />
              {/* Bottom-Right Corner (with subtle visual grip) */}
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

              {/* Draggable Window Title Bar */}
              <div
                onPointerDown={(e) => {
                  const target = e.target as HTMLElement | null;
                  if (target?.closest('button')) return;
                  e.preventDefault();
                  onFocusWindow(win.boardId);
                  setInteraction({
                    mode: 'move',
                    boardId: win.boardId,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: win.x,
                    origY: win.y,
                    origW: win.width,
                    origH: win.height,
                  });
                }}
                onDoubleClick={() => snapWindow(win, 'full')}
                className="px-3 py-2 border-b border-white/10 bg-[#16181F] flex items-center justify-between gap-2 cursor-move select-none shrink-0 touch-none"
              >
                <div className="flex items-center gap-2 min-w-0">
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
                    onClick={() => snapWindow(win, 'left')}
                    title="ชิดซ้ายครึ่งจอ"
                    className="hidden sm:inline-flex p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                  >
                    <span className="w-3.5 h-3 rounded-[2px] border border-current flex p-[1px]">
                      <span className="w-1/2 bg-current rounded-[1px]" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => snapWindow(win, 'right')}
                    title="ชิดขวาครึ่งจอ"
                    className="hidden sm:inline-flex p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                  >
                    <span className="w-3.5 h-3 rounded-[2px] border border-current flex justify-end p-[1px]">
                      <span className="w-1/2 bg-current rounded-[1px]" />
                    </span>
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

              {/* Window Body (Scrollable Items) */}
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
                        win.width >= 680 ? 3 : win.width >= 380 ? 2 : 1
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
