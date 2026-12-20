import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Film,
  Image as ImageIcon,
  Layers,
  Link2,
  Lock,
  Maximize2,
  Pencil,
  Play,
  Plus,
  StickyNote,
  FileText,
  X,
} from 'lucide-react';
import { SmartThumb } from './SmartThumb';
import type { Board, SavedItem } from '../types/pinora';

export type WorkspaceLayoutMode = '2' | '3' | '4';

export interface BoardWorkspaceModalProps {
  open: boolean;
  layout: WorkspaceLayoutMode;
  paneTargets: string[];
  looseBoardId: string;
  privateLooseBoardId: string;
  boards: Board[];
  looseItems: SavedItem[];
  privateLooseItems: SavedItem[];
  privateUnlocked: boolean;
  hasPrivatePasscode: boolean;
  onChangeLayout: (layout: WorkspaceLayoutMode) => void;
  onChangePaneTarget: (paneIndex: number, targetId: string) => void;
  onSwitchToSingle: (boardId: string | null) => void;
  onClose: () => void;
  onMoveItem: (sourceBoardId: string, itemId: string, targetBoardId: string) => void;
  onOpenViewer: (item: SavedItem, list: SavedItem[]) => void;
  onOpenEdit: (boardId: string, item: SavedItem) => void;
  onAddItem: (boardId: string) => void;
  onUnlockPrivateInPlace: () => void;
}

const UNLOCK_PRIVATE_VALUE = '__unlock_private__';

export const BoardWorkspaceModal: React.FC<BoardWorkspaceModalProps> = ({
  open,
  layout,
  paneTargets,
  looseBoardId,
  privateLooseBoardId,
  boards,
  looseItems,
  privateLooseItems,
  privateUnlocked,
  hasPrivatePasscode,
  onChangeLayout,
  onChangePaneTarget,
  onSwitchToSingle,
  onClose,
  onMoveItem,
  onOpenViewer,
  onOpenEdit,
  onAddItem,
  onUnlockPrivateInPlace,
}) => {
  const [draggingCard, setDraggingCard] = useState<{
    itemId: string;
    sourceBoardId: string;
    sourcePaneIdx: number;
  } | null>(null);
  const [dragOverPaneIdx, setDragOverPaneIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!open) {
      setDraggingCard(null);
      setDragOverPaneIdx(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const paneCount = layout === '4' ? 4 : layout === '3' ? 3 : 2;

  const boardMap = useMemo(() => {
    const map = new Map<string, Board>();
    for (const b of boards) map.set(b.id, b);
    return map;
  }, [boards]);

  if (!open) return null;

  const getPaneMeta = (targetId: string) => {
    if (targetId === looseBoardId) {
      return {
        title: 'หน้าหลัก (นอกบอร์ด)',
        items: looseItems,
        isPrivate: false,
        color: undefined as string | undefined,
      };
    }
    if (targetId === privateLooseBoardId) {
      return {
        title: 'พื้นที่ส่วนตัว (นอกบอร์ด)',
        items: privateUnlocked ? privateLooseItems : [],
        isPrivate: true,
        color: undefined as string | undefined,
      };
    }
    const b = boardMap.get(targetId);
    if (b) {
      return {
        title: b.title,
        items: b.items,
        isPrivate: Boolean(b.isPrivate),
        color: b.color,
      };
    }
    return {
      title: 'หน้าหลัก (นอกบอร์ด)',
      items: looseItems,
      isPrivate: false,
      color: undefined as string | undefined,
    };
  };

  const activePaneIds = Array.from({ length: paneCount }, (_, idx) => {
    const raw = paneTargets[idx] || looseBoardId;
    if (raw === looseBoardId) return looseBoardId;
    if (raw === privateLooseBoardId) return privateUnlocked ? privateLooseBoardId : looseBoardId;
    if (boardMap.has(raw)) return raw;
    return looseBoardId;
  });

  const gridClass =
    layout === '4'
      ? 'grid-cols-1 grid-rows-2 lg:grid-cols-2 lg:grid-rows-2'
      : layout === '3'
      ? 'grid-cols-1 grid-rows-2 lg:grid-cols-2 lg:grid-rows-2'
      : 'grid-cols-1 grid-rows-2 lg:grid-cols-2 lg:grid-rows-1';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-2.5 sm:px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-label="โหมดแบ่งจอหลายบอร์ด"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-md"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-[1440px] h-[calc(100dvh-2rem)] sm:h-[calc(100dvh-2.5rem)] max-h-[calc(100dvh-env(safe-area-inset-top)-1.5rem)] bg-[#0f1015]/95 backdrop-blur-xl rounded-[22px] sm:rounded-[26px] border border-white/15 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-white/10 bg-zinc-900/90 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[13.5px] sm:text-[15px] font-bold text-white truncate">
              โหมดแบ่งจอจัดระเบียบ
            </span>
            <span className="hidden md:inline text-[11.5px] text-zinc-400">
              • ลากการ์ดข้ามช่องได้ทุกช่อง
            </span>
          </div>

          {/* Snap Layout Switcher */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.06] border border-white/10">
              {/* 1 Pane (Return to single board) */}
              <button
                type="button"
                onClick={() => {
                  const first = activePaneIds[0];
                  onSwitchToSingle(
                    first && first !== looseBoardId && first !== privateLooseBoardId ? first : null
                  );
                }}
                title="กลับไปโหมด 1 ช่องปกติ"
                aria-label="กลับไปโหมด 1 ช่องปกติ"
                className="px-2 py-1.5 rounded-lg text-[11px] font-medium text-zinc-300 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 transition-colors"
              >
                <span className="w-4 h-3.5 rounded-[3px] border border-current inline-block" />
                <span className="hidden sm:inline">1 ช่อง</span>
              </button>

              {/* 2 Panes (Top/Bottom on mobile, Left/Right on desktop) */}
              <button
                type="button"
                onClick={() => onChangeLayout('2')}
                title="แบ่ง 2 ช่อง"
                aria-label="แบ่ง 2 ช่อง"
                className={`px-2 py-1.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors ${
                  layout === '2'
                    ? 'bg-white text-zinc-950 font-semibold'
                    : 'text-zinc-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="w-4 h-3.5 rounded-[3px] border border-current flex flex-col lg:flex-row gap-[1.5px] p-[1.5px]">
                  <span className="flex-1 bg-current/40 rounded-[1px]" />
                  <span className="flex-1 bg-current/40 rounded-[1px]" />
                </span>
                <span>2 ช่อง</span>
              </button>

              {/* 3 Panes (Desktop lg+ only) */}
              <button
                type="button"
                onClick={() => onChangeLayout('3')}
                title="แบ่ง 3 ช่อง (ซ้ายใหญ่ + ขวาบน/ล่าง)"
                aria-label="แบ่ง 3 ช่อง"
                className={`hidden lg:inline-flex px-2 py-1.5 rounded-lg text-[11px] font-medium items-center gap-1.5 transition-colors ${
                  layout === '3'
                    ? 'bg-white text-zinc-950 font-semibold'
                    : 'text-zinc-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="w-4 h-3.5 rounded-[3px] border border-current grid grid-cols-2 grid-rows-2 gap-[1.5px] p-[1.5px]">
                  <span className="row-span-2 bg-current/40 rounded-[1px]" />
                  <span className="bg-current/40 rounded-[1px]" />
                  <span className="bg-current/40 rounded-[1px]" />
                </span>
                <span>3 ช่อง</span>
              </button>

              {/* 4 Panes 2x2 (Desktop lg+ only) */}
              <button
                type="button"
                onClick={() => onChangeLayout('4')}
                title="แบ่ง 4 ช่อง (2×2)"
                aria-label="แบ่ง 4 ช่อง"
                className={`hidden lg:inline-flex px-2 py-1.5 rounded-lg text-[11px] font-medium items-center gap-1.5 transition-colors ${
                  layout === '4'
                    ? 'bg-white text-zinc-950 font-semibold'
                    : 'text-zinc-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="w-4 h-3.5 rounded-[3px] border border-current grid grid-cols-2 grid-rows-2 gap-[1.5px] p-[1.5px]">
                  <span className="bg-current/40 rounded-[1px]" />
                  <span className="bg-current/40 rounded-[1px]" />
                  <span className="bg-current/40 rounded-[1px]" />
                  <span className="bg-current/40 rounded-[1px]" />
                </span>
                <span>4 ช่อง</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดโหมดแบ่งจอ"
              className="p-1.5 sm:p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Panes Grid */}
        <div className={`flex-1 min-h-0 grid gap-2 sm:gap-3 p-2 sm:p-3 overflow-hidden ${gridClass}`}>
          {activePaneIds.map((targetId, paneIdx) => {
            // On mobile (< lg), cap visible panes to 2 even if desktop was 3 or 4
            const hiddenOnMobile = paneIdx >= 2 ? 'hidden lg:flex' : 'flex';
            const spanClass = layout === '3' && paneIdx === 0 ? 'lg:row-span-2' : '';
            const meta = getPaneMeta(targetId);
            const isDropTarget =
              Boolean(draggingCard) &&
              draggingCard!.sourcePaneIdx !== paneIdx &&
              draggingCard!.sourceBoardId !== targetId &&
              dragOverPaneIdx === paneIdx;

            // For 2-pane mobile quick-move arrow (Pane 0 <-> Pane 1)
            const quickTargetIdx = paneIdx === 0 ? 1 : 0;
            const quickTargetId = activePaneIds[quickTargetIdx];
            const canQuickMoveMobile =
              paneIdx < 2 && Boolean(quickTargetId) && quickTargetId !== targetId;
            const quickTargetMeta = canQuickMoveMobile ? getPaneMeta(quickTargetId) : null;

            return (
              <section
                key={`pane-${paneIdx}`}
                onDragOver={(e) => {
                  if (!draggingCard) return;
                  if (draggingCard.sourcePaneIdx === paneIdx || draggingCard.sourceBoardId === targetId) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOverPaneIdx(paneIdx);
                }}
                onDragLeave={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                  if (dragOverPaneIdx === paneIdx) setDragOverPaneIdx(null);
                }}
                onDrop={(e) => {
                  if (!draggingCard) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const { sourceBoardId, itemId, sourcePaneIdx } = draggingCard;
                  setDraggingCard(null);
                  setDragOverPaneIdx(null);
                  if (sourcePaneIdx !== paneIdx && sourceBoardId !== targetId) {
                    onMoveItem(sourceBoardId, itemId, targetId);
                  }
                }}
                style={
                  meta.color && !isDropTarget
                    ? { borderColor: `${meta.color}55` }
                    : undefined
                }
                className={`relative min-h-0 flex-col rounded-2xl bg-[#14161d]/95 border transition-all overflow-hidden ${hiddenOnMobile} ${spanClass} ${
                  isDropTarget
                    ? 'border-emerald-400 ring-2 ring-emerald-400/50 bg-emerald-950/20'
                    : 'border-white/10'
                }`}
              >
                {/* Drop overlay */}
                {isDropTarget && (
                  <div className="pointer-events-none absolute inset-0 z-20 bg-emerald-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
                    <span className="px-4 py-2 rounded-full bg-emerald-500 text-zinc-950 text-[12.5px] font-bold shadow-xl text-center">
                      ปล่อยเพื่อย้ายมาที่ "{meta.title}"
                    </span>
                  </div>
                )}

                {/* Pane Header */}
                <div className="px-3 py-2 border-b border-white/10 bg-zinc-900/80 flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {meta.isPrivate && (
                      <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    )}
                    <select
                      aria-label={`เลือกบอร์ดช่องที่ ${paneIdx + 1}`}
                      value={targetId}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === UNLOCK_PRIVATE_VALUE) {
                          onUnlockPrivateInPlace();
                          return;
                        }
                        onChangePaneTarget(paneIdx, val);
                      }}
                      className="min-w-0 flex-1 bg-zinc-950/90 border border-white/15 rounded-xl px-2.5 py-1.5 text-[12.5px] font-semibold text-zinc-100 focus:outline-none focus:ring-1 focus:ring-white/30 truncate cursor-pointer"
                    >
                      <option value={looseBoardId}>
                        หน้าหลัก (นอกบอร์ด) ({looseItems.length})
                      </option>
                      {privateUnlocked && (
                        <option value={privateLooseBoardId}>
                          🔒 พื้นที่ส่วนตัว (นอกบอร์ด) ({privateLooseItems.length})
                        </option>
                      )}
                      {boards.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.isPrivate ? '🔒 ' : ''}
                          {b.title} ({b.items.length})
                        </option>
                      ))}
                      {!privateUnlocked && (
                        <option value={UNLOCK_PRIVATE_VALUE}>
                          {hasPrivatePasscode
                            ? '🔓 ปลดล็อกเพื่อเลือกบอร์ดส่วนตัว...'
                            : '🔐 ตั้งรหัสเพื่อใช้พื้นที่ส่วนตัว...'}
                        </option>
                      )}
                    </select>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[11px] text-zinc-400 tabular-nums px-1.5">
                      {meta.items.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAddItem(targetId)}
                      title={`เพิ่มรายการลงใน "${meta.title}"`}
                      aria-label={`เพิ่มรายการลงใน ${meta.title}`}
                      className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Pane Items */}
                <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">
                  {meta.items.length === 0 ? (
                    <div className="h-full min-h-[110px] rounded-xl border border-dashed border-white/10 flex flex-col items-center justify-center text-center p-4 text-zinc-500 gap-1">
                      <p className="text-[12px]">ยังไม่มีรายการในช่องนี้</p>
                      <p className="text-[11px] text-zinc-500/80">
                        ลากการ์ดจากช่องอื่นมาปล่อยที่นี่ได้เลย
                      </p>
                    </div>
                  ) : (
                    <div
                      className={`grid gap-2 ${
                        layout === '4'
                          ? 'grid-cols-1 xl:grid-cols-2'
                          : 'grid-cols-1 sm:grid-cols-2'
                      }`}
                    >
                      {meta.items.map((item) => {
                        const isDraggingThis =
                          draggingCard?.itemId === item.id &&
                          draggingCard?.sourcePaneIdx === paneIdx;
                        return (
                          <div
                            key={item.id}
                            draggable
                            onDragStart={(e) => {
                              setDraggingCard({
                                itemId: item.id,
                                sourceBoardId: targetId,
                                sourcePaneIdx: paneIdx,
                              });
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/pinora-workspace-item', item.id);
                            }}
                            onDragEnd={() => {
                              setDraggingCard(null);
                              setDragOverPaneIdx(null);
                            }}
                            className={`group rounded-xl bg-[#101218] border p-2 flex items-center gap-2.5 cursor-grab active:cursor-grabbing transition-all ${
                              isDraggingThis
                                ? 'opacity-45 scale-[0.98] border-emerald-400/50'
                                : 'border-white/10 hover:border-white/25'
                            }`}
                          >
                            {/* Compact Thumbnail */}
                            <button
                              type="button"
                              onClick={() => onOpenViewer(item, meta.items)}
                              className="relative w-14 h-12 rounded-lg overflow-hidden bg-white/[0.06] shrink-0 flex items-center justify-center text-zinc-400"
                              title="เปิดดู"
                            >
                              {item.thumbnail ? (
                                <SmartThumb
                                  src={item.thumbnail}
                                  referer={item.mediaReferer || item.url}
                                  alt={item.title}
                                  className="w-full h-full object-cover"
                                  fallback={
                                    item.type === 'video' ? (
                                      <Film className="w-4 h-4" />
                                    ) : item.type === 'image' ? (
                                      <ImageIcon className="w-4 h-4" />
                                    ) : (
                                      <Link2 className="w-4 h-4" />
                                    )
                                  }
                                />
                              ) : item.type === 'note' ? (
                                <StickyNote className="w-4 h-4" />
                              ) : item.type === 'video' ? (
                                <Film className="w-4 h-4" />
                              ) : item.type === 'image' ? (
                                <ImageIcon className="w-4 h-4" />
                              ) : item.type === 'file' ? (
                                <FileText className="w-4 h-4" />
                              ) : (
                                <Link2 className="w-4 h-4" />
                              )}
                              {item.type === 'video' && (
                                <span className="absolute inset-0 flex items-center justify-center bg-black/30">
                                  <Play className="w-3.5 h-3.5 text-white fill-white" />
                                </span>
                              )}
                              {item.mediaItems && item.mediaItems.length > 1 && (
                                <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/80 text-[9px] font-bold text-white inline-flex items-center gap-0.5">
                                  <Layers className="w-2 h-2" />
                                  {item.mediaItems.length}
                                </span>
                              )}
                            </button>

                            {/* Title + Meta */}
                            <div
                              className="min-w-0 flex-1 cursor-pointer"
                              onClick={() => onOpenViewer(item, meta.items)}
                            >
                              <p className="text-[12px] font-semibold text-zinc-100 truncate">
                                {item.title}
                              </p>
                              {(item.subtitle || item.content || item.url) && (
                                <p className="text-[10.5px] text-zinc-400 truncate mt-0.5">
                                  {item.subtitle || item.content || item.url}
                                </p>
                              )}
                            </div>

                            {/* Quick Actions */}
                            <div className="flex items-center gap-1 shrink-0">
                              {canQuickMoveMobile && quickTargetMeta && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onMoveItem(targetId, item.id, quickTargetId);
                                  }}
                                  title={
                                    paneIdx === 0
                                      ? `ย้ายลงไป "${quickTargetMeta.title}"`
                                      : `ย้ายขึ้นไป "${quickTargetMeta.title}"`
                                  }
                                  aria-label={
                                    paneIdx === 0
                                      ? `ย้ายลงไป ${quickTargetMeta.title}`
                                      : `ย้ายขึ้นไป ${quickTargetMeta.title}`
                                  }
                                  className="lg:hidden p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 transition-colors"
                                >
                                  {paneIdx === 0 ? (
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenViewer(item, meta.items);
                                }}
                                title="เปิดดู"
                                aria-label="เปิดดู"
                                className="hidden sm:inline-flex p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/10 transition-colors"
                              >
                                <Maximize2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenEdit(targetId, item);
                                }}
                                title="แก้ไข / ย้าย"
                                aria-label="แก้ไขหรือย้าย"
                                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/10 transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
};
