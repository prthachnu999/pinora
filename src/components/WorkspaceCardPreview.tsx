import React, { useEffect, useState } from 'react';
import type { SavedItem } from '../types/pinora';
import {
  fetchGoogleSheetData,
  getDriveToken,
  type GoogleSheetDataResult,
} from '../services/googleDriveService';
import {
  fetchGoogleDocData,
  fetchGoogleFormData,
  fetchGoogleSlidesData,
  type GoogleDocDataResult,
  type GoogleFormDataResult,
  type GoogleSlidesDataResult,
} from '../services/googleWorkspaceService';
import {
  extractGoogleDocId,
  extractGoogleFormEditId,
  extractGoogleSheetId,
  extractGoogleSlidesId,
} from '../services/linkPreviewService';

type PreviewKind = 'form' | 'sheet' | 'doc' | 'slides';

type PreviewPayload =
  | { kind: 'form'; data: GoogleFormDataResult }
  | { kind: 'sheet'; data: GoogleSheetDataResult }
  | { kind: 'doc'; data: GoogleDocDataResult }
  | { kind: 'slides'; data: GoogleSlidesDataResult };

// Module-level cache prevents redundant API calls during re-renders or S/M/L/List toggles.
const previewPromiseCache = new Map<string, Promise<PreviewPayload | null>>();

function detectWorkspacePreview(url?: string): { kind: PreviewKind; id: string } | null {
  if (!url) return null;
  const formId = extractGoogleFormEditId(url);
  if (formId) return { kind: 'form', id: formId };
  const sheetId = extractGoogleSheetId(url);
  if (sheetId) return { kind: 'sheet', id: sheetId };
  const docId = extractGoogleDocId(url);
  if (docId) return { kind: 'doc', id: docId };
  const slidesId = extractGoogleSlidesId(url);
  if (slidesId) return { kind: 'slides', id: slidesId };
  return null;
}

interface WorkspaceCardPreviewProps {
  item: SavedItem;
  userId?: string | null;
  compact?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  fallback: React.ReactNode;
}

export function WorkspaceCardPreview({
  item,
  userId,
  compact = false,
  onClick,
  fallback,
}: WorkspaceCardPreviewProps) {
  const target = detectWorkspacePreview(item.url);
  const cacheKey = target && userId ? `${userId}:${target.kind}:${target.id}` : null;
  const [payload, setPayload] = useState<PreviewPayload | null>(null);

  useEffect(() => {
    setPayload(null);
    if (!target || !cacheKey || !userId) return;
    const token = getDriveToken(userId);
    if (!token) return;

    let cancelled = false;
    let promise = previewPromiseCache.get(cacheKey);
    if (!promise) {
      promise = (async (): Promise<PreviewPayload | null> => {
        try {
          if (target.kind === 'form') {
            return { kind: 'form', data: await fetchGoogleFormData(target.id, token) };
          }
          if (target.kind === 'sheet') {
            return { kind: 'sheet', data: await fetchGoogleSheetData(target.id, token) };
          }
          if (target.kind === 'doc') {
            return { kind: 'doc', data: await fetchGoogleDocData(target.id, token) };
          }
          return { kind: 'slides', data: await fetchGoogleSlidesData(target.id, token) };
        } catch {
          return null;
        }
      })();
      previewPromiseCache.set(cacheKey, promise);
    }

    promise.then((res) => {
      if (!cancelled && res) {
        setPayload(res);
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey, userId]);

  if (!payload) {
    return <>{fallback}</>;
  }

  const aspectCls = compact ? 'aspect-[16/9] mb-2' : 'aspect-[16/10] mb-2.5';

  if (payload.kind === 'form') {
    const firstQuestions = payload.data.items
      .filter((it) => it.kind === 'question' || it.kind === 'grid')
      .slice(0, 2);
    return (
      <button
        type="button"
        onClick={onClick}
        className={`relative w-full ${aspectCls} rounded-xl overflow-hidden border border-violet-400/25 bg-[#151420] hover:border-violet-400/50 transition-colors text-left flex flex-col`}
      >
        <div className="h-1.5 w-full bg-violet-500 shrink-0" />
        <div className="flex-1 p-2.5 overflow-hidden flex flex-col gap-1.5">
          <p className="text-[11px] font-bold text-white line-clamp-2 leading-tight">
            {payload.data.title}
          </p>
          <div className="space-y-1">
            {firstQuestions.map((q, idx) => (
              <div
                key={idx}
                className="text-[9.5px] text-zinc-400 bg-white/[0.04] rounded px-1.5 py-0.5 truncate"
              >
                ○ {q.title}
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between px-2 py-1 bg-black/35 border-t border-white/[0.06] shrink-0">
          <span className="text-[9.5px] font-semibold text-violet-300">
            {payload.data.questionCount} ข้อ • {payload.data.responses.length} คำตอบ
          </span>
          <span className="px-1.5 py-0.5 rounded bg-violet-600/80 text-white text-[9px] font-semibold">
            Forms
          </span>
        </div>
      </button>
    );
  }

  if (payload.kind === 'sheet') {
    const rows = payload.data.rows;
    const header = (rows[0] || []).slice(0, 3);
    const body = rows.slice(1, 4);
    const dataRowCount = Math.max(0, rows.length - 1);
    return (
      <button
        type="button"
        onClick={onClick}
        className={`relative w-full ${aspectCls} rounded-xl overflow-hidden border border-emerald-400/25 bg-[#0E1714] hover:border-emerald-400/50 transition-colors text-left flex flex-col`}
      >
        <div className="px-2 py-1 bg-emerald-500/20 border-b border-emerald-400/20 shrink-0 flex items-center justify-between gap-1">
          <span className="text-[9.5px] font-bold text-emerald-200 truncate">
            {payload.data.spreadsheetTitle}
          </span>
          <span className="text-[9px] text-emerald-300/90 shrink-0 tabular-nums">
            {dataRowCount} แถว
          </span>
        </div>
        <div className="flex-1 overflow-hidden p-1.5">
          {header.length > 0 ? (
            <table className="w-full table-fixed border-collapse text-[9px]">
              <thead>
                <tr className="bg-emerald-500/15 text-emerald-100">
                  {header.map((h, ci) => (
                    <th
                      key={ci}
                      className="px-1 py-0.5 font-semibold truncate border border-white/10 text-left"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((r, ri) => (
                  <tr key={ri} className="text-zinc-300">
                    {header.map((_, ci) => (
                      <td
                        key={ci}
                        className="px-1 py-0.5 truncate border border-white/[0.07]"
                      >
                        {r[ci] || ''}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="h-full flex items-center justify-center text-[10px] text-zinc-500">
              ตารางยังว่าง
            </div>
          )}
        </div>
        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-emerald-600/85 text-white text-[9px] font-semibold">
          Sheets
        </span>
      </button>
    );
  }

  if (payload.kind === 'doc') {
    const lines = payload.data.blocks
      .filter((b): b is Extract<typeof b, { text: string }> => 'text' in b)
      .slice(0, 3);
    return (
      <button
        type="button"
        onClick={onClick}
        className={`relative w-full ${aspectCls} rounded-xl overflow-hidden border border-sky-400/25 bg-[#111621] hover:border-sky-400/50 transition-colors text-left flex flex-col`}
      >
        <div className="h-1.5 w-full bg-sky-500 shrink-0" />
        <div className="flex-1 p-2.5 overflow-hidden space-y-1">
          <p className="text-[11px] font-bold text-white truncate">{payload.data.title}</p>
          {lines.map((l, idx) => (
            <p key={idx} className="text-[9.5px] text-zinc-400 truncate leading-snug">
              {l.text}
            </p>
          ))}
        </div>
        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-sky-600/85 text-white text-[9px] font-semibold">
          Docs
        </span>
      </button>
    );
  }

  const firstSlide = payload.data.slides[0];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative w-full ${aspectCls} rounded-xl overflow-hidden border border-amber-400/25 bg-[#1B1710] hover:border-amber-400/50 transition-colors text-left flex flex-col`}
    >
      <div className="flex-1 p-2.5 overflow-hidden flex flex-col justify-center gap-1">
        <p className="text-[11px] font-bold text-amber-100 line-clamp-2 leading-tight">
          {firstSlide?.texts[0] || payload.data.title}
        </p>
        {firstSlide?.texts[1] && (
          <p className="text-[9.5px] text-zinc-400 truncate">{firstSlide.texts[1]}</p>
        )}
      </div>
      <div className="flex items-center justify-between px-2 py-1 bg-black/35 border-t border-white/[0.06] shrink-0">
        <span className="text-[9.5px] font-semibold text-amber-300">
          {payload.data.slides.length} สไลด์
        </span>
        <span className="px-1.5 py-0.5 rounded bg-amber-600/85 text-white text-[9px] font-semibold">
          Slides
        </span>
      </div>
    </button>
  );
}
