import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckSquare,
  CloudDownload,
  Copy,
  Download,
  ExternalLink,
  LayoutGrid,
  List,
  Loader2,
  Maximize2,
  MoreHorizontal,
  Pencil,
  Play,
  Share2,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { SavedItem } from '../types/pinora';
import { isAudioItem } from '../services/mediaService';

export interface ItemStudioSendInfo {
  canSend: boolean;
  mode: 'file' | 'url' | 'none';
  shortLabel: string;
  tooltip: string;
}

interface ItemCardActionsProps {
  item: SavedItem;
  canDownload: boolean;
  canArchiveToDrive?: boolean;
  isArchivingToDrive?: boolean;
  studioSend: ItemStudioSendInfo;
  disabledBusy?: boolean;
  compact?: boolean;
  onOpenViewer: () => void;
  onShare: () => void;
  onDownload: () => void;
  onArchiveToDrive?: () => void;
  onSendStudioOs: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onDelete: () => void;
}

export const ItemCardActions: React.FC<ItemCardActionsProps> = ({
  item,
  canDownload,
  canArchiveToDrive,
  isArchivingToDrive,
  studioSend,
  disabledBusy,
  compact,
  onOpenViewer,
  onShare,
  onDownload,
  onArchiveToDrive,
  onSendStudioOs,
  onEdit,
  onCopy,
  onDelete,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <div
      className={`flex items-center justify-between gap-1.5 ${
        compact ? '' : 'pt-2 border-t border-white/[0.08]'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={onOpenViewer}
          className="px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-zinc-100 bg-white/10 hover:bg-white/20 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
        >
          {item.type === 'video' ? (
            <>
              <Play className="w-3 h-3 shrink-0" /> เล่น
            </>
          ) : isAudioItem(item) ? (
            <>
              <Play className="w-3 h-3 shrink-0" /> ฟังเสียง
            </>
          ) : (
            <>
              <Maximize2 className="w-3 h-3 shrink-0" /> เปิดดู
            </>
          )}
        </button>

        <button
          type="button"
          aria-label="แชร์รายการนี้"
          title="แชร์ส่งตรง หรือสร้างลิงก์แชร์ออนไลน์"
          onClick={onShare}
          className="px-2 py-1.5 rounded-lg text-[11.5px] font-medium text-zinc-200 bg-white/[0.05] hover:bg-white/15 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
        >
          <Share2 className="w-3 h-3 shrink-0" /> แชร์
        </button>
      </div>

      <div className="relative shrink-0" ref={menuRef} data-pinora-popover="true">
        <button
          type="button"
          aria-label="ตัวเลือกเพิ่มเติม"
          title="ตัวเลือกเพิ่มเติม"
          onClick={() => setMenuOpen((v) => !v)}
          className={`p-1.5 rounded-lg border transition-colors ${
            menuOpen
              ? 'bg-white/15 border-white/25 text-white'
              : 'bg-white/[0.05] border-white/10 text-zinc-300 hover:bg-white/10 hover:text-white'
          }`}
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>

        {menuOpen && (
          <div className="absolute right-0 bottom-full mb-1.5 w-52 rounded-2xl bg-[#14161D] border border-white/15 shadow-2xl p-1.5 z-40 space-y-0.5">
            {canArchiveToDrive && onArchiveToDrive && !item.driveFileId && (
              <button
                type="button"
                disabled={disabledBusy || isArchivingToDrive}
                onClick={() => {
                  if (isArchivingToDrive) return;
                  setMenuOpen(false);
                  onArchiveToDrive();
                }}
                className="w-full px-2.5 py-2 rounded-xl text-left text-[12px] font-medium text-emerald-300 hover:bg-emerald-500/15 flex items-center gap-2 disabled:opacity-40 transition-colors"
              >
                {isArchivingToDrive ? (
                  <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-emerald-400" />
                ) : (
                  <CloudDownload className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                )}
                <span>{isArchivingToDrive ? 'กำลังเก็บลง Drive...' : 'เก็บไฟล์ลง Google Drive'}</span>
              </button>
            )}

            {studioSend.canSend && (
              <button
                type="button"
                disabled={disabledBusy}
                onClick={() => {
                  setMenuOpen(false);
                  onSendStudioOs();
                }}
                className="w-full px-2.5 py-2 rounded-xl text-left text-[12px] font-medium text-cyan-300 hover:bg-cyan-500/15 flex items-center gap-2 disabled:opacity-40 transition-colors"
              >
                {studioSend.mode === 'url' ? (
                  <CloudDownload className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">{studioSend.shortLabel}</span>
              </button>
            )}

            {canDownload && (
              <button
                type="button"
                disabled={disabledBusy}
                onClick={() => {
                  setMenuOpen(false);
                  onDownload();
                }}
                className="w-full px-2.5 py-2 rounded-xl text-left text-[12px] text-zinc-200 hover:bg-white/[0.08] flex items-center gap-2 disabled:opacity-40 transition-colors"
              >
                <Download className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                <span>ดาวน์โหลดไฟล์</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onEdit();
              }}
              className="w-full px-2.5 py-2 rounded-xl text-left text-[12px] text-zinc-200 hover:bg-white/[0.08] flex items-center gap-2 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
              <span>แก้ไข / ย้ายบอร์ด</span>
            </button>

            {(item.url || item.content) && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onCopy();
                }}
                className="w-full px-2.5 py-2 rounded-xl text-left text-[12px] text-zinc-200 hover:bg-white/[0.08] flex items-center gap-2 transition-colors"
              >
                <Copy className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                <span>
                  {item.url ? 'คัดลอกลิงก์' : item.content ? 'คัดลอกเนื้อหา' : 'คัดลอกชื่อรายการ'}
                </span>
              </button>
            )}

            {item.url && /^https?:\/\//i.test(item.url) && (
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
                className="w-full px-2.5 py-2 rounded-xl text-left text-[12px] text-zinc-200 hover:bg-white/[0.08] flex items-center gap-2 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                <span>เปิดลิงก์ต้นฉบับ</span>
              </a>
            )}

            <div className="my-1 border-t border-white/10" />

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onDelete();
              }}
              className="w-full px-2.5 py-2 rounded-xl text-left text-[12px] text-rose-400 hover:bg-rose-500/15 flex items-center gap-2 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>ย้ายไปถังขยะ</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

interface ViewModeToggleProps {
  mode: 'grid' | 'list';
  onChange: (mode: 'grid' | 'list') => void;
}

export const ViewModeToggle: React.FC<ViewModeToggleProps> = ({ mode, onChange }) => {
  return (
    <div
      className="inline-flex items-center rounded-full border border-white/15 bg-white/[0.04] overflow-hidden shrink-0"
      role="group"
      aria-label="สลับมุมมองรายการและการ์ด"
    >
      <button
        type="button"
        onClick={() => onChange('list')}
        title="มุมมองรายการ (List)"
        aria-pressed={mode === 'list'}
        className={`px-3 py-1.5 inline-flex items-center gap-1.5 text-[12px] font-medium transition-colors border-r border-white/15 ${
          mode === 'list'
            ? 'bg-sky-500/25 text-sky-200'
            : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
        }`}
      >
        {mode === 'list' && <Check className="w-3.5 h-3.5 shrink-0" />}
        <List className="w-3.5 h-3.5 shrink-0" />
      </button>
      <button
        type="button"
        onClick={() => onChange('grid')}
        title="มุมมองการ์ด (Grid)"
        aria-pressed={mode === 'grid'}
        className={`px-3 py-1.5 inline-flex items-center gap-1.5 text-[12px] font-medium transition-colors ${
          mode === 'grid'
            ? 'bg-sky-500/25 text-sky-200'
            : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
        }`}
      >
        {mode === 'grid' && <Check className="w-3.5 h-3.5 shrink-0" />}
        <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
      </button>
    </div>
  );
};

interface BoardHeaderActionsMenuProps {
  hasItems: boolean;
  disabledBusy?: boolean;
  showChecklist: boolean;
  checklistDone: number;
  checklistTotal: number;
  onSplitWorkspace: () => void;
  onShareBoard: () => void;
  onDownloadBoard: () => void;
  onToggleChecklist: () => void;
}

export const BoardHeaderActionsMenu: React.FC<BoardHeaderActionsMenuProps> = ({
  hasItems,
  disabledBusy,
  showChecklist,
  checklistDone,
  checklistTotal,
  onSplitWorkspace,
  onShareBoard,
  onDownloadBoard,
  onToggleChecklist,
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative shrink-0" ref={ref} data-pinora-popover="true">
      <button
        type="button"
        aria-label="เมนูจัดการบอร์ด"
        title="ตัวเลือกบอร์ดเพิ่มเติม"
        onClick={() => setOpen((v) => !v)}
        className={`p-2 rounded-xl border transition-colors ${
          open
            ? 'bg-white/15 border-white/25 text-white'
            : 'bg-white/[0.06] border-white/10 text-zinc-300 hover:bg-white/10 hover:text-white'
        }`}
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1.5 w-56 rounded-2xl bg-[#14161D] border border-white/15 shadow-2xl p-1.5 z-50 space-y-0.5">
          {hasItems && (
            <>
              <button
                type="button"
                disabled={disabledBusy}
                onClick={() => {
                  setOpen(false);
                  onShareBoard();
                }}
                className="w-full px-3 py-2 rounded-xl text-left text-[12.5px] font-medium text-cyan-300 hover:bg-cyan-500/15 flex items-center gap-2.5 disabled:opacity-40 transition-colors"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>แชร์ทั้งบอร์ด</span>
              </button>
              <button
                type="button"
                disabled={disabledBusy}
                onClick={() => {
                  setOpen(false);
                  onDownloadBoard();
                }}
                className="w-full px-3 py-2 rounded-xl text-left text-[12.5px] text-zinc-200 hover:bg-white/[0.08] flex items-center gap-2.5 disabled:opacity-40 transition-colors"
              >
                <Download className="w-4 h-4 shrink-0 text-zinc-400" />
                <span>ดาวน์โหลดทั้งบอร์ด (.zip)</span>
              </button>
              <div className="my-1 border-t border-white/10" />
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onSplitWorkspace();
            }}
            className="w-full px-3 py-2 rounded-xl text-left text-[12.5px] text-zinc-200 hover:bg-white/[0.08] flex items-center gap-2.5 transition-colors"
          >
            <LayoutGrid className="w-4 h-4 shrink-0 text-zinc-400" />
            <span>เปิดโหมดแบ่งจอ</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onToggleChecklist();
            }}
            className="w-full px-3 py-2 rounded-xl text-left text-[12.5px] text-zinc-200 hover:bg-white/[0.08] flex items-center justify-between gap-2 transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <CheckSquare className="w-4 h-4 shrink-0 text-zinc-400" />
              <span>{showChecklist ? 'ซ่อนรายการที่ต้องทำ' : 'แสดงรายการที่ต้องทำ'}</span>
            </span>
            {checklistTotal > 0 && (
              <span className="text-[11px] tabular-nums px-1.5 py-0.5 rounded-full bg-white/10 text-zinc-200">
                {checklistDone}/{checklistTotal}
              </span>
            )}
          </button>
        </div>
      )}
    </div>
  );
};
