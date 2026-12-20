import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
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
  RotateCcw,
  StickyNote,
  Unlock,
  X,
} from 'lucide-react';
import { SmartThumb } from './SmartThumb';
import type { Board, SavedItem } from '../types/pinora';

export type WorkspaceLayoutMode = '2' | '3' | '4';
type PaneViewMode = 'grid' | 'list';
type DividerKind = 'col' | 'leftRow' | 'rightRow';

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

const clampSplit = (val: number) => Math.min(76, Math.max(24, val));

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
  // Explorer-style tabs per pane (4 slots max)
  const [paneTabs, setPaneTabs] = useState<string[][]>([[], [], [], []]);
  // Visual Grid vs Compact List per pane
  const [paneViewModes, setPaneViewModes] = useState<PaneViewMode[]>([
    'grid',
    'grid',
    'grid',
    'grid',
  ]);
  // Open "+" tab picker popover for a pane
  const [tabPickerPaneIdx, setTabPickerPaneIdx] = useState<number | null>(null);

  // Drag-and-drop state
  const [draggingCard, setDraggingCard] = useState<{
    itemId: string;
    sourceBoardId: string;
    sourcePaneIdx: number;
  } | null>(null);
  const [dragOverPaneIdx, setDragOverPaneIdx] = useState<number | null>(null);
  const [dragOverTabKey, setDragOverTabKey] = useState<string | null>(null);

  // Resizable split ratios (desktop lg+)
  const [splitX, setSplitX] = useState<number>(50);
  const [splitLeftY, setSplitLeftY] = useState<number>(50);
  const [splitRightY, setSplitRightY] = useState<number>(50);
  const [activeDivider, setActiveDivider] = useState<DividerKind | null>(null);

  const desktopContainerRef = useRef<HTMLDivElement | null>(null);
  const leftColRef = useRef<HTMLDivElement | null>(null);
  const rightColRef = useRef<HTMLDivElement | null>(null);

  const boardMap = useMemo(() => {
    const map = new Map<string, Board>();
    for (const b of boards) map.set(b.id, b);
    return map;
  }, [boards]);

  const normalizeTarget = (raw?: string): string => {
    if (!raw || raw === looseBoardId) return looseBoardId;
    if (raw === privateLooseBoardId) return privateUnlocked ? privateLooseBoardId : looseBoardId;
    if (boardMap.has(raw)) {
      const b = boardMap.get(raw)!;
      if (b.isPrivate && !privateUnlocked) return looseBoardId;
      return raw;
    }
    return looseBoardId;
  };

  // Sync paneTabs whenever modal opens or paneTargets / boards change
  useEffect(() => {
    if (!open) {
      setDraggingCard(null);
      setDragOverPaneIdx(null);
      setDragOverTabKey(null);
      setTabPickerPaneIdx(null);
      setActiveDivider(null);
      return;
    }
    setPaneTabs((prev) =>
      Array.from({ length: 4 }, (_, idx) => {
        const activeId = normalizeTarget(paneTargets[idx]);
        const validPrev = (prev[idx] || []).filter((id) => {
          if (id === looseBoardId) return true;
          if (id === privateLooseBoardId) return privateUnlocked;
          const b = boardMap.get(id);
          return Boolean(b && (!b.isPrivate || privateUnlocked));
        });
        if (validPrev.length === 0) return [activeId];
        if (!validPrev.includes(activeId)) return [...validPrev, activeId];
        return validPrev;
      })
    );
  }, [open, paneTargets, boards, privateUnlocked, looseBoardId, privateLooseBoardId]);

  // Close tab picker on outside click
  useEffect(() => {
    if (tabPickerPaneIdx === null) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-tab-picker="true"]')) return;
      setTabPickerPaneIdx(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [tabPickerPaneIdx]);

  // Handle pointer dragging of split dividers
  useEffect(() => {
    if (!activeDivider) return;
    const onPointerMove = (e: PointerEvent) => {
      if (activeDivider === 'col' && desktopContainerRef.current) {
        const rect = desktopContainerRef.current.getBoundingClientRect();
        if (rect.width > 0) {
          setSplitX(clampSplit(((e.clientX - rect.left) / rect.width) * 100));
        }
      } else if (activeDivider === 'leftRow' && leftColRef.current) {
        const rect = leftColRef.current.getBoundingClientRect();
        if (rect.height > 0) {
          setSplitLeftY(clampSplit(((e.clientY - rect.top) / rect.height) * 100));
        }
      } else if (activeDivider === 'rightRow' && rightColRef.current) {
        const rect = rightColRef.current.getBoundingClientRect();
        if (rect.height > 0) {
          setSplitRightY(clampSplit(((e.clientY - rect.top) / rect.height) * 100));
        }
      }
    };
    const onPointerUp = () => setActiveDivider(null);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [activeDivider]);

  if (!open) return null;

  const paneCount = layout === '4' ? 4 : layout === '3' ? 3 : 2;
  const isCustomSplit =
    Math.abs(splitX - 50) > 1 ||
    (layout === '4' && Math.abs(splitLeftY - 50) > 1) ||
    ((layout === '3' || layout === '4') && Math.abs(splitRightY - 50) > 1);

  const resetSplits = () => {
    setSplitX(50);
    setSplitLeftY(50);
    setSplitRightY(50);
  };

  const getPaneMeta = (targetId: string) => {
    if (targetId === looseBoardId) {
      return {
        title: 'หน้าหลัก (นอกบอร์ด)',
        shortTitle: 'หน้าหลัก',
        items: looseItems,
        isPrivate: false,
        isLoose: true,
        color: undefined as string | undefined,
      };
    }
    if (targetId === privateLooseBoardId) {
      return {
        title: 'พื้นที่ส่วนตัว (นอกบอร์ด)',
        shortTitle: 'ส่วนตัว (นอกบอร์ด)',
        items: privateUnlocked ? privateLooseItems : [],
        isPrivate: true,
        isLoose: true,
        color: undefined as string | undefined,
      };
    }
    const b = boardMap.get(targetId);
    if (b) {
      return {
        title: b.title,
        shortTitle: b.title,
        items: b.items,
        isPrivate: Boolean(b.isPrivate),
        isLoose: false,
        color: b.color,
      };
    }
    return {
      title: 'หน้าหลัก (นอกบอร์ด)',
      shortTitle: 'หน้าหลัก',
      items: looseItems,
      isPrivate: false,
      isLoose: true,
      color: undefined as string | undefined,
    };
  };

  const activePaneIds = Array.from({ length: paneCount }, (_, idx) =>
    normalizeTarget(paneTargets[idx])
  );

  const openTabInPane = (paneIdx: number, targetId: string) => {
    setPaneTabs((prev) =>
      prev.map((tabs, i) => {
        if (i !== paneIdx) return tabs;
        if (tabs.includes(targetId)) return tabs;
        return [...tabs, targetId];
      })
    );
    onChangePaneTarget(paneIdx, targetId);
    setTabPickerPaneIdx(null);
  };

  const closeTabInPane = (paneIdx: number, tabId: string) => {
    const currentTabs = paneTabs[paneIdx] || [];
    if (currentTabs.length <= 1) return;
    const nextTabs = currentTabs.filter((id) => id !== tabId);
    setPaneTabs((prev) => prev.map((tabs, i) => (i === paneIdx ? nextTabs : tabs)));
    if (activePaneIds[paneIdx] === tabId && nextTabs[0]) {
      onChangePaneTarget(paneIdx, nextTabs[0]);
    }
  };

  const togglePaneViewMode = (paneIdx: number) => {
    setPaneViewModes((prev) =>
      prev.map((m, i) => (i === paneIdx ? (m === 'grid' ? 'list' : 'grid') : m))
    );
  };

  const regularBoards = boards.filter((b) => !b.isPrivate);
  const privateBoards = boards.filter((b) => b.isPrivate);

  const renderPane = (paneIdx: number, isMobileContext: boolean) => {
    const targetId = activePaneIds[paneIdx] || looseBoardId;
    const meta = getPaneMeta(targetId);
    const tabs = paneTabs[paneIdx]?.length ? paneTabs[paneIdx] : [targetId];
    const viewMode = paneViewModes[paneIdx] || 'grid';
    const isDropTarget =
      Boolean(draggingCard) &&
      draggingCard!.sourcePaneIdx !== paneIdx &&
      draggingCard!.sourceBoardId !== targetId &&
      dragOverPaneIdx === paneIdx;

    // Mobile 2-pane quick move (Pane 0 <-> Pane 1)
    const quickTargetIdx = paneIdx === 0 ? 1 : 0;
    const quickTargetId = activePaneIds[quickTargetIdx];
    const canQuickMoveMobile =
      isMobileContext && paneIdx < 2 && Boolean(quickTargetId) && quickTargetId !== targetId;
    const quickTargetMeta = canQuickMoveMobile ? getPaneMeta(quickTargetId) : null;

    // Responsive grid columns inside pane
    const gridColsClass = isMobileContext
      ? 'grid-cols-2 sm:grid-cols-3'
      : layout === '2'
      ? 'grid-cols-2 xl:grid-cols-3'
      : layout === '3' && paneIdx === 0
      ? 'grid-cols-2 xl:grid-cols-3'
      : 'grid-cols-2';

    return (
      <section
        key={`pane-${isMobileContext ? 'm' : 'd'}-${paneIdx}`}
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
          setDragOverTabKey(null);
          if (sourcePaneIdx !== paneIdx && sourceBoardId !== targetId) {
            onMoveItem(sourceBoardId, itemId, targetId);
          }
        }}
        style={
          meta.color && !isDropTarget
            ? { borderColor: `${meta.color}45` }
            : undefined
        }
        className={`relative flex-1 min-h-0 min-w-0 flex flex-col rounded-2xl bg-[#111216]/90 border transition-colors overflow-hidden ${
          isDropTarget
            ? 'border-emerald-400 ring-2 ring-emerald-400/50 bg-emerald-950/20'
            : 'border-white/10'
        }`}
      >
        {/* Full-Pane Drop Overlay */}
        {isDropTarget && (
          <div className="pointer-events-none absolute inset-0 z-20 bg-emerald-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
            <span className="px-4 py-2 rounded-full bg-emerald-500 text-zinc-950 text-[12.5px] font-bold shadow-xl text-center">
              ปล่อยเพื่อย้ายมาที่ "{meta.title}"
            </span>
          </div>
        )}

        {/* Explorer-Style Tab Strip Header */}
        <div className="relative px-2 pt-2 pb-1.5 border-b border-white/10 bg-[#121318] flex items-center gap-1.5 shrink-0">
          {/* Scrollable Tabs */}
          <div className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar">
            {tabs.map((tabId) => {
              const tMeta = getPaneMeta(tabId);
              const isActive = tabId === targetId;
              const tabKey = `${paneIdx}:${tabId}`;
              const isTabDropHover =
                Boolean(draggingCard) &&
                draggingCard!.sourceBoardId !== tabId &&
                dragOverTabKey === tabKey;

              return (
                <div
                  key={tabId}
                  onDragOver={(e) => {
                    if (!draggingCard || draggingCard.sourceBoardId === tabId) return;
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                    setDragOverTabKey(tabKey);
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                    if (dragOverTabKey === tabKey) setDragOverTabKey(null);
                  }}
                  onDrop={(e) => {
                    if (!draggingCard) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const { sourceBoardId, itemId } = draggingCard;
                    setDraggingCard(null);
                    setDragOverPaneIdx(null);
                    setDragOverTabKey(null);
                    if (sourceBoardId !== tabId) {
                      onMoveItem(sourceBoardId, itemId, tabId);
                    }
                  }}
                  className={`group/tab relative flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 rounded-xl text-[12px] max-w-[190px] shrink-0 border transition-all cursor-pointer select-none ${
                    isTabDropHover
                      ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 ring-1 ring-emerald-400/60'
                      : isActive
                      ? 'bg-[#16181F] border-white/20 text-white font-semibold shadow-sm'
                      : 'bg-transparent border-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
                  }`}
                  onClick={() => onChangePaneTarget(paneIdx, tabId)}
                  title={`${tMeta.title} (${tMeta.items.length} รายการ)`}
                >
                  {tMeta.isPrivate ? (
                    <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                  ) : tMeta.isLoose ? (
                    <Home className="w-3 h-3 text-sky-300 shrink-0" />
                  ) : tMeta.color ? (
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: tMeta.color }}
                    />
                  ) : (
                    <FolderOpen className="w-3 h-3 text-zinc-400 shrink-0" />
                  )}
                  <span className="truncate">{tMeta.shortTitle}</span>
                  <span className="text-[10.5px] text-zinc-400 tabular-nums shrink-0">
                    {tMeta.items.length}
                  </span>
                  {tabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTabInPane(paneIdx, tabId);
                      }}
                      aria-label={`ปิดแท็บ ${tMeta.title}`}
                      className="p-0.5 rounded-md text-zinc-500 hover:text-white hover:bg-white/15 transition-colors shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}

            {/* "+" Add / Switch Tab Button */}
            <div className="relative shrink-0" data-tab-picker="true">
              <button
                type="button"
                onClick={() =>
                  setTabPickerPaneIdx((prev) => (prev === paneIdx ? null : paneIdx))
                }
                title="เปิดแท็บบอร์ดเพิ่มในช่องนี้"
                aria-label={`เปิดแท็บบอร์ดเพิ่มในช่องที่ ${paneIdx + 1}`}
                className={`p-1.5 rounded-xl border transition-colors ${
                  tabPickerPaneIdx === paneIdx
                    ? 'bg-white text-zinc-950 border-white'
                    : 'bg-white/[0.05] hover:bg-white/15 text-zinc-300 border-white/10'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Right Pane Controls: View Toggle + Add Item */}
          <div className="flex items-center gap-1 shrink-0 pl-1 border-l border-white/10">
            <button
              type="button"
              onClick={() => togglePaneViewMode(paneIdx)}
              title={viewMode === 'grid' ? 'สลับเป็นรายการย่อ' : 'สลับเป็นการ์ดรูปภาพ'}
              aria-label={viewMode === 'grid' ? 'สลับเป็นรายการย่อ' : 'สลับเป็นการ์ดรูปภาพ'}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              {viewMode === 'grid' ? (
                <List className="w-3.5 h-3.5" />
              ) : (
                <LayoutGrid className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onAddItem(targetId)}
              title={`เพิ่มรายการลงใน "${meta.title}"`}
              aria-label={`เพิ่มรายการลงใน ${meta.title}`}
              className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3 h-3" />
              <span className="hidden sm:inline">เพิ่ม</span>
            </button>
          </div>

          {/* Custom Tab Picker Popover */}
          {tabPickerPaneIdx === paneIdx && (
            <div
              data-tab-picker="true"
              className="absolute left-2 top-full mt-1.5 z-30 w-64 max-w-[calc(100%-1rem)] max-h-72 overflow-y-auto rounded-2xl bg-[#16181F] border border-white/15 shadow-2xl p-1.5 space-y-0.5"
            >
              <p className="px-2.5 py-1 text-[10.5px] font-semibold text-zinc-400">
                เลือกบอร์ดเพื่อเปิดแท็บในช่องนี้
              </p>

              {/* Home Loose */}
              <button
                type="button"
                onClick={() => openTabInPane(paneIdx, looseBoardId)}
                className={`w-full px-2.5 py-2 rounded-xl text-left text-[12px] flex items-center justify-between gap-2 transition-colors ${
                  targetId === looseBoardId
                    ? 'bg-white/15 text-white font-semibold'
                    : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Home className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  <span className="truncate">หน้าหลัก (นอกบอร์ด)</span>
                </span>
                <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">
                  {looseItems.length}
                </span>
              </button>

              {/* Regular Boards */}
              {regularBoards.length > 0 && (
                <>
                  <div className="my-1 border-t border-white/10" />
                  {regularBoards.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => openTabInPane(paneIdx, b.id)}
                      className={`w-full px-2.5 py-2 rounded-xl text-left text-[12px] flex items-center justify-between gap-2 transition-colors ${
                        targetId === b.id
                          ? 'bg-white/15 text-white font-semibold'
                          : 'text-zinc-200 hover:bg-white/10'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: b.color || '#71717a' }}
                        />
                        <span className="truncate">{b.title}</span>
                      </span>
                      <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">
                        {b.items.length}
                      </span>
                    </button>
                  ))}
                </>
              )}

              {/* Private Space Section */}
              <div className="my-1 border-t border-white/10" />
              {privateUnlocked ? (
                <>
                  <button
                    type="button"
                    onClick={() => openTabInPane(paneIdx, privateLooseBoardId)}
                    className={`w-full px-2.5 py-2 rounded-xl text-left text-[12px] flex items-center justify-between gap-2 transition-colors ${
                      targetId === privateLooseBoardId
                        ? 'bg-amber-500/20 text-amber-200 font-semibold'
                        : 'text-amber-200/90 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      <span className="truncate">พื้นที่ส่วนตัว (นอกบอร์ด)</span>
                    </span>
                    <span className="text-[11px] text-amber-300/80 tabular-nums shrink-0">
                      {privateLooseItems.length}
                    </span>
                  </button>
                  {privateBoards.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => openTabInPane(paneIdx, b.id)}
                      className={`w-full px-2.5 py-2 rounded-xl text-left text-[12px] flex items-center justify-between gap-2 transition-colors ${
                        targetId === b.id
                          ? 'bg-amber-500/20 text-amber-200 font-semibold'
                          : 'text-amber-200/90 hover:bg-white/10'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        <span className="truncate">{b.title}</span>
                      </span>
                      <span className="text-[11px] text-amber-300/80 tabular-nums shrink-0">
                        {b.items.length}
                      </span>
                    </button>
                  ))}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTabPickerPaneIdx(null);
                    onUnlockPrivateInPlace();
                  }}
                  className="w-full px-2.5 py-2 rounded-xl text-left text-[12px] text-amber-300 hover:bg-amber-500/15 flex items-center gap-2 transition-colors"
                >
                  <Unlock className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {hasPrivatePasscode
                      ? 'ปลดล็อกเพื่อเปิดบอร์ดส่วนตัว...'
                      : 'ตั้งรหัสเพื่อใช้พื้นที่ส่วนตัว...'}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Pane Content Area */}
        <div className="flex-1 min-h-0 overflow-y-auto p-2.5 sm:p-3">
          {meta.items.length === 0 ? (
            <div className="h-full min-h-[120px] rounded-2xl border border-dashed border-white/10 flex flex-col items-center justify-center text-center p-5 text-zinc-500 gap-1.5">
              <p className="text-[12.5px] font-medium text-zinc-400">
                ยังไม่มีรายการใน "{meta.title}"
              </p>
              <p className="text-[11px] text-zinc-500">
                ลากการ์ดจากช่องอื่นมาปล่อยที่นี่ หรือกดปุ่ม "+ เพิ่ม" ด้านบนได้เลย
              </p>
            </div>
          ) : viewMode === 'grid' ? (
            /* Visual Thumbnail Grid Cards */
            <div className={`grid gap-2.5 ${gridColsClass}`}>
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
                      setDragOverTabKey(null);
                    }}
                    className={`group rounded-2xl bg-[#14161D] border overflow-hidden flex flex-col cursor-grab active:cursor-grabbing transition-all ${
                      isDraggingThis
                        ? 'opacity-40 scale-[0.97] border-emerald-400/60'
                        : 'border-white/10 hover:border-white/25'
                    }`}
                  >
                    {/* Large Visual Cover */}
                    <div
                      onClick={() => onOpenViewer(item, meta.items)}
                      className="relative aspect-[16/10] w-full bg-white/[0.04] overflow-hidden flex items-center justify-center cursor-pointer"
                    >
                      {item.thumbnail ? (
                        <SmartThumb
                          src={item.thumbnail}
                          referer={item.mediaReferer || item.url}
                          alt={item.title}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          fallback={
                            item.type === 'video' ? (
                              <Film className="w-6 h-6 text-zinc-500" />
                            ) : item.type === 'image' ? (
                              <ImageIcon className="w-6 h-6 text-zinc-500" />
                            ) : (
                              <Link2 className="w-6 h-6 text-zinc-500" />
                            )
                          }
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-1.5 text-zinc-500 p-3 text-center">
                          {item.type === 'note' ? (
                            <StickyNote className="w-6 h-6 text-amber-400/80" />
                          ) : item.type === 'video' ? (
                            <Film className="w-6 h-6 text-purple-400/80" />
                          ) : item.type === 'image' ? (
                            <ImageIcon className="w-6 h-6 text-emerald-400/80" />
                          ) : item.type === 'file' ? (
                            <FileText className="w-6 h-6 text-sky-400/80" />
                          ) : (
                            <Link2 className="w-6 h-6 text-zinc-400" />
                          )}
                        </div>
                      )}

                      {item.type === 'video' && (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                          <span className="w-9 h-9 rounded-full bg-black/65 backdrop-blur-sm border border-white/20 flex items-center justify-center">
                            <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                          </span>
                        </span>
                      )}

                      {item.mediaItems && item.mediaItems.length > 1 && (
                        <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-black/75 backdrop-blur-sm text-[10px] font-bold text-white inline-flex items-center gap-1">
                          <Layers className="w-2.5 h-2.5" />
                          {item.mediaItems.length}
                        </span>
                      )}

                      {/* Hover Overlay Quick Actions (Desktop) */}
                      <div className="hidden lg:flex absolute top-2 left-2 items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenViewer(item, meta.items);
                          }}
                          title="เปิดดู"
                          aria-label="เปิดดู"
                          className="p-1.5 rounded-lg bg-black/70 hover:bg-black/90 text-white backdrop-blur-sm transition-colors"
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
                          className="p-1.5 rounded-lg bg-black/70 hover:bg-black/90 text-white backdrop-blur-sm transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Card Footer */}
                    <div className="p-2.5 flex items-center justify-between gap-2">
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
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 transition-colors"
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
                            onOpenEdit(targetId, item);
                          }}
                          title="แก้ไข / ย้าย"
                          aria-label="แก้ไขหรือย้าย"
                          className="lg:hidden p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* Compact List View */
            <div className="space-y-1.5">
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
                      setDragOverTabKey(null);
                    }}
                    className={`group rounded-xl bg-[#14161D] border p-2 flex items-center gap-2.5 cursor-grab active:cursor-grabbing transition-all ${
                      isDraggingThis
                        ? 'opacity-40 scale-[0.98] border-emerald-400/60'
                        : 'border-white/10 hover:border-white/25'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenViewer(item, meta.items)}
                      className="relative w-14 h-11 rounded-lg overflow-hidden bg-white/[0.06] shrink-0 flex items-center justify-center text-zinc-400"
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
                    </button>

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
                          className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 transition-colors"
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
  };

  return (
    <div
      className={`fixed inset-0 z-50 bg-[#0C0D11] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)] ${
        activeDivider === 'col'
          ? 'select-none cursor-col-resize'
          : activeDivider
          ? 'select-none cursor-row-resize'
          : ''
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="โหมดแบ่งจอจัดระเบียบหลายบอร์ด"
    >
      {/* Full-Width Top Command Bar (Safe-Area Aware) */}
      <header className="px-3 sm:px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 border-b border-white/10 bg-[#121318] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/15 border border-white/10 text-zinc-200 hover:text-white text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>กลับหน้าหลัก</span>
          </button>
          <div className="min-w-0 hidden sm:block">
            <span className="text-[14px] font-bold text-white truncate">
              จัดระเบียบหลายบอร์ด
            </span>
            <span className="hidden xl:inline ml-2 text-[11.5px] text-zinc-400">
              • ลากการ์ดข้ามช่อง/ข้ามแท็บ หรือลากเส้นแบ่งเพื่อปรับขนาดได้
            </span>
          </div>
        </div>

        {/* Right Controls: Reset Split + Snap Layout Switcher */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isCustomSplit && (
            <button
              type="button"
              onClick={resetSplits}
              title="รีเซ็ตขนาดช่องให้เท่ากัน"
              aria-label="รีเซ็ตขนาดช่องให้เท่ากัน"
              className="hidden lg:inline-flex px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/15 border border-white/10 text-[11.5px] text-zinc-300 hover:text-white items-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>รีเซ็ตขนาด</span>
            </button>
          )}

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.06] border border-white/10">
            {/* 1 Pane */}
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

            {/* 2 Panes */}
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
                <span className="flex-1 bg-current opacity-40 rounded-[1px]" />
                <span className="flex-1 bg-current opacity-40 rounded-[1px]" />
              </span>
              <span>2 ช่อง</span>
            </button>

            {/* 3 Panes (Desktop lg+) */}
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
                <span className="row-span-2 bg-current opacity-40 rounded-[1px]" />
                <span className="bg-current opacity-40 rounded-[1px]" />
                <span className="bg-current opacity-40 rounded-[1px]" />
              </span>
              <span>3 ช่อง</span>
            </button>

            {/* 4 Panes (Desktop lg+) */}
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
                <span className="bg-current opacity-40 rounded-[1px]" />
                <span className="bg-current opacity-40 rounded-[1px]" />
                <span className="bg-current opacity-40 rounded-[1px]" />
                <span className="bg-current opacity-40 rounded-[1px]" />
              </span>
              <span>4 ช่อง</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Layout (< lg): 2 Panes Top / Bottom */}
      <div className="flex-1 min-h-0 flex flex-col gap-2 p-2 lg:hidden overflow-hidden">
        {renderPane(0, true)}
        {renderPane(1, true)}
      </div>

      {/* Desktop Layout (lg+): Full-Screen Resizable Split Panes */}
      <div
        ref={desktopContainerRef}
        className="hidden lg:flex flex-1 min-h-0 p-2.5 overflow-hidden"
      >
        {/* Left Column */}
        <div
          ref={leftColRef}
          style={{ width: `${splitX}%` }}
          className="min-w-0 min-h-0 flex flex-col overflow-hidden"
        >
          {layout === '4' ? (
            <>
              <div
                style={{ height: `${splitLeftY}%` }}
                className="min-h-0 flex flex-col overflow-hidden"
              >
                {renderPane(0, false)}
              </div>
              <div
                role="separator"
                aria-orientation="horizontal"
                onPointerDown={() => setActiveDivider('leftRow')}
                onDoubleClick={() => setSplitLeftY(50)}
                title="ลากเพื่อปรับความสูง (ดับเบิลคลิกเพื่อรีเซ็ต)"
                className="h-2.5 shrink-0 flex items-center justify-center cursor-row-resize group"
              >
                <span
                  className={`h-1 w-14 rounded-full transition-colors ${
                    activeDivider === 'leftRow'
                      ? 'bg-emerald-400'
                      : 'bg-white/10 group-hover:bg-white/35'
                  }`}
                />
              </div>
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {renderPane(2, false)}
              </div>
            </>
          ) : (
            renderPane(0, false)
          )}
        </div>

        {/* Center Vertical Resizable Divider */}
        <div
          role="separator"
          aria-orientation="vertical"
          onPointerDown={() => setActiveDivider('col')}
          onDoubleClick={() => setSplitX(50)}
          title="ลากเพื่อปรับความกว้าง (ดับเบิลคลิกเพื่อรีเซ็ต)"
          className="w-2.5 shrink-0 flex items-center justify-center cursor-col-resize group"
        >
          <span
            className={`w-1 h-16 rounded-full transition-colors ${
              activeDivider === 'col'
                ? 'bg-emerald-400'
                : 'bg-white/10 group-hover:bg-white/35'
            }`}
          />
        </div>

        {/* Right Column */}
        <div
          ref={rightColRef}
          className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
        >
          {layout === '2' ? (
            renderPane(1, false)
          ) : (
            <>
              <div
                style={{ height: `${splitRightY}%` }}
                className="min-h-0 flex flex-col overflow-hidden"
              >
                {renderPane(1, false)}
              </div>
              <div
                role="separator"
                aria-orientation="horizontal"
                onPointerDown={() => setActiveDivider('rightRow')}
                onDoubleClick={() => setSplitRightY(50)}
                title="ลากเพื่อปรับความสูง (ดับเบิลคลิกเพื่อรีเซ็ต)"
                className="h-2.5 shrink-0 flex items-center justify-center cursor-row-resize group"
              >
                <span
                  className={`h-1 w-14 rounded-full transition-colors ${
                    activeDivider === 'rightRow'
                      ? 'bg-emerald-400'
                      : 'bg-white/10 group-hover:bg-white/35'
                  }`}
                />
              </div>
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {renderPane(layout === '3' ? 2 : 3, false)}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
