import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import type { SavedItem } from '../types/pinora';
import { getDriveToken, refreshDriveTokenFromServer } from '../services/googleDriveService';
import {
  fetchGoogleDocData,
  fetchGoogleFormData,
  fetchGoogleSlidesData,
  GoogleWorkspaceFetchError,
  type GoogleDocDataResult,
  type GoogleFormDataResult,
  type GoogleSlidesDataResult,
} from '../services/googleWorkspaceService';

export type GoogleWorkspaceViewerKind = 'form' | 'doc' | 'slides';

interface GoogleWorkspaceViewerProps {
  kind: GoogleWorkspaceViewerKind;
  resourceId: string;
  item: SavedItem;
  userId?: string | null;
  onCopy: (text: string, label?: string) => void;
  onReconnectGoogle?: () => void;
}

const KIND_META: Record<
  GoogleWorkspaceViewerKind,
  {
    label: string;
    openLabel: string;
    badgeCls: string;
    accentBtnCls: string;
    spinnerCls: string;
    iconBoxCls: string;
  }
> = {
  form: {
    label: 'Google Forms',
    openLabel: 'เปิดใน Google Forms',
    badgeCls: 'bg-violet-500/15 border-violet-400/30 text-violet-300',
    accentBtnCls: 'bg-violet-500 hover:bg-violet-400 text-white',
    spinnerCls: 'text-violet-400',
    iconBoxCls: 'bg-violet-500/15 border-violet-400/30 text-violet-300',
  },
  doc: {
    label: 'Google Docs',
    openLabel: 'เปิดใน Google Docs',
    badgeCls: 'bg-sky-500/15 border-sky-400/30 text-sky-300',
    accentBtnCls: 'bg-sky-500 hover:bg-sky-400 text-zinc-950',
    spinnerCls: 'text-sky-400',
    iconBoxCls: 'bg-sky-500/15 border-sky-400/30 text-sky-300',
  },
  slides: {
    label: 'Google Slides',
    openLabel: 'เปิดใน Google Slides',
    badgeCls: 'bg-amber-500/15 border-amber-400/30 text-amber-300',
    accentBtnCls: 'bg-amber-500 hover:bg-amber-400 text-zinc-950',
    spinnerCls: 'text-amber-400',
    iconBoxCls: 'bg-amber-500/15 border-amber-400/30 text-amber-300',
  },
};

function formatQuestionHeading(num: number, title: string): string {
  // Avoid "1. 1. เพศ" when the Google Form question title already starts with a number.
  if (/^\s*(?:\d+|[๐-๙]+)(?:\.(?:\d+|[๐-๙]+))*\s*[.)]?\s+/.test(title)) {
    return title;
  }
  return `${num}. ${title}`;
}

export function GoogleWorkspaceViewer({
  kind,
  resourceId,
  item,
  userId,
  onCopy,
  onReconnectGoogle,
}: GoogleWorkspaceViewerProps) {
  const meta = KIND_META[kind];
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [error, setError] = useState<{
    code: string;
    message: string;
    activationUrl?: string;
  } | null>(null);

  const [formData, setFormData] = useState<GoogleFormDataResult | null>(null);
  const [formTab, setFormTab] = useState<'questions' | 'responses'>('questions');

  const [docData, setDocData] = useState<GoogleDocDataResult | null>(null);
  const [slidesData, setSlidesData] = useState<GoogleSlidesDataResult | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setFormData(null);
    setDocData(null);
    setSlidesData(null);
    setSlideIdx(0);

    const runFetch = async (token: string) => {
      if (kind === 'form') return fetchGoogleFormData(resourceId, token);
      if (kind === 'doc') return fetchGoogleDocData(resourceId, token);
      return fetchGoogleSlidesData(resourceId, token);
    };

    void (async () => {
      try {
        let token = getDriveToken(userId) || (await refreshDriveTokenFromServer(userId));
        if (!token) {
          throw new GoogleWorkspaceFetchError(
            'AUTH_REQUIRED',
            `กรุณาเชื่อมต่อบัญชี Google เพื่อเปิดดู ${meta.label}`
          );
        }
        let result: GoogleFormDataResult | GoogleDocDataResult | GoogleSlidesDataResult;
        try {
          result = await runFetch(token);
        } catch (err) {
          if (err instanceof GoogleWorkspaceFetchError && err.code === 'AUTH_EXPIRED') {
            const renewed = await refreshDriveTokenFromServer(userId);
            if (!renewed) throw err;
            result = await runFetch(renewed);
          } else {
            throw err;
          }
        }
        if (cancelled) return;
        if (kind === 'form') setFormData(result as GoogleFormDataResult);
        else if (kind === 'doc') setDocData(result as GoogleDocDataResult);
        else setSlidesData(result as GoogleSlidesDataResult);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof GoogleWorkspaceFetchError) {
          setError({
            code: err.code,
            message: err.message,
            activationUrl: err.activationUrl,
          });
        } else {
          setError({
            code: 'FAILED',
            message: err instanceof Error ? err.message : `ไม่สามารถโหลดข้อมูล ${meta.label} ได้`,
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [kind, resourceId, userId, refreshTick, meta.label]);

  const resolvedTitle =
    formData?.title || docData?.title || slidesData?.title || item.title;

  const showReconnectBtn =
    Boolean(onReconnectGoogle) &&
    Boolean(
      error &&
        (error.code === 'SCOPE_INSUFFICIENT' ||
          error.code === 'AUTH_REQUIRED' ||
          error.code === 'NOT_FOUND' ||
          error.code === 'FORBIDDEN')
    );

  return (
    <div
      data-viewer-ui="true"
      onClick={(e) => e.stopPropagation()}
      className="relative z-10 w-full max-w-5xl h-[82vh] flex flex-col gap-2"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#121318]/90 border border-white/10 text-[12px] text-zinc-300">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`px-2 py-0.5 rounded-md border text-[10.5px] font-bold tracking-wide shrink-0 ${meta.badgeCls}`}
          >
            {meta.label}
          </span>
          <span className="truncate text-zinc-200 font-medium">{resolvedTitle}</span>
          {kind === 'form' && formData && (
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-white/[0.07] text-zinc-400 text-[10.5px] shrink-0 tabular-nums">
              {formData.questionCount} ข้อ • {formData.responses.length} คำตอบ
            </span>
          )}
          {kind === 'slides' && slidesData && (
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-white/[0.07] text-zinc-400 text-[10.5px] shrink-0 tabular-nums">
              {slidesData.slides.length} สไลด์
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => setRefreshTick((t) => t + 1)}
            className="shrink-0 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 font-medium text-[11.5px] inline-flex items-center gap-1 border border-white/15 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">รีเฟรช</span>
          </button>
          {item.url && (
            <>
              <button
                type="button"
                onClick={() => onCopy(item.url!, 'คัดลอกลิงก์แล้ว')}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 font-medium text-[11.5px] inline-flex items-center gap-1 border border-white/15"
              >
                <Copy className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">คัดลอกลิงก์</span>
              </button>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 px-3 py-1 rounded-lg bg-white text-zinc-950 font-semibold text-[11.5px] inline-flex items-center gap-1 hover:bg-zinc-200"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {meta.openLabel}
              </a>
            </>
          )}
        </div>
      </div>

      {/* Form Sub-Tabs */}
      {kind === 'form' && formData && !loading && !error && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFormTab('questions')}
            className={`px-3 py-1.5 rounded-xl text-[11.5px] font-medium border transition-colors ${
              formTab === 'questions'
                ? 'bg-violet-500/20 border-violet-400/40 text-violet-200'
                : 'bg-[#121318]/90 border-white/10 text-zinc-400 hover:text-zinc-200 hover:bg-white/10'
            }`}
          >
            คำถาม ({formData.questionCount})
          </button>
          <button
            type="button"
            onClick={() => setFormTab('responses')}
            className={`px-3 py-1.5 rounded-xl text-[11.5px] font-medium border transition-colors ${
              formTab === 'responses'
                ? 'bg-violet-500/20 border-violet-400/40 text-violet-200'
                : 'bg-[#121318]/90 border-white/10 text-zinc-400 hover:text-zinc-200 hover:bg-white/10'
            }`}
          >
            คำตอบ ({formData.responses.length})
          </button>
          {formData.responderUri && (
            <a
              href={formData.responderUri}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-auto px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/15 border border-white/10 text-zinc-300 text-[11.5px] inline-flex items-center gap-1"
            >
              <ExternalLink className="w-3 h-3" />
              หน้าสำหรับส่งให้คนตอบ
            </a>
          )}
        </div>
      )}

      {/* Body Stage */}
      <div className="relative w-full flex-1 overflow-auto rounded-2xl border border-white/15 bg-[#0F1115] select-text">
        {loading ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-zinc-300 p-6">
            <Loader2 className={`w-7 h-7 animate-spin ${meta.spinnerCls}`} />
            <span className="text-[13px]">กำลังโหลดข้อมูลจาก {meta.label}...</span>
          </div>
        ) : error ? (
          <div className="h-full flex items-center justify-center p-6">
            <div className="max-w-md w-full bg-[#16181F] border border-white/10 rounded-2xl p-6 text-center space-y-4">
              <div
                className={`w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto ${meta.iconBoxCls}`}
              >
                <FileText className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h4 className="text-[15px] font-bold text-white">
                  {showReconnectBtn
                    ? 'ต้องเชื่อมต่อ Google ใหม่เพื่อเปิดสิทธิ์ทั้งหมด'
                    : error.code === 'API_DISABLED'
                    ? `ยังไม่ได้เปิดใช้งาน ${meta.label} API`
                    : `ไม่สามารถโหลด ${meta.label} ได้`}
                </h4>
                <p className="text-[12.5px] text-zinc-400 leading-relaxed">{error.message}</p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {showReconnectBtn && onReconnectGoogle && (
                  <button
                    type="button"
                    onClick={() => onReconnectGoogle()}
                    className={`px-4 py-2 rounded-xl font-semibold text-[12.5px] inline-flex items-center gap-1.5 ${meta.accentBtnCls}`}
                  >
                    <RefreshCw className="w-4 h-4" />
                    เชื่อมต่อ Google ใหม่ (อนุญาตทีเดียวครบทุกบริการ)
                  </button>
                )}
                {error.code === 'API_DISABLED' && error.activationUrl && (
                  <a
                    href={error.activationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`px-4 py-2 rounded-xl font-semibold text-[12.5px] inline-flex items-center gap-1.5 ${meta.accentBtnCls}`}
                  >
                    <ExternalLink className="w-4 h-4" />
                    เปิดใช้งาน API
                  </a>
                )}
                {item.url && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-zinc-100 font-medium text-[12.5px] inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-4 h-4" />
                    {meta.openLabel}
                  </a>
                )}
              </div>
            </div>
          </div>
        ) : kind === 'form' && formData ? (
          <div className="max-w-3xl mx-auto p-4 sm:p-6 space-y-3">
            {formTab === 'questions' ? (
              <>
                <div className="rounded-2xl bg-[#161822] border border-violet-400/25 border-t-4 border-t-violet-500 p-5 space-y-1.5">
                  <h4 className="text-lg font-bold text-white">{formData.title}</h4>
                  {formData.description && (
                    <p className="text-[13px] text-zinc-300 whitespace-pre-wrap leading-relaxed">
                      {formData.description}
                    </p>
                  )}
                </div>
                {formData.items.map((entry, idx) => {
                  if (entry.kind === 'section') {
                    return (
                      <div
                        key={idx}
                        className="rounded-2xl bg-violet-500/10 border border-violet-400/25 px-5 py-3.5 mt-4 space-y-1"
                      >
                        <div className="text-[14px] font-bold text-violet-200">{entry.title}</div>
                        {entry.description && (
                          <div className="text-[12px] text-zinc-300 whitespace-pre-wrap">
                            {entry.description}
                          </div>
                        )}
                      </div>
                    );
                  }
                  if (entry.kind === 'text') {
                    return (
                      <div
                        key={idx}
                        className="rounded-2xl bg-[#14161D] border border-white/10 px-5 py-3 space-y-1"
                      >
                        {entry.title && (
                          <div className="text-[13.5px] font-semibold text-zinc-100">
                            {entry.title}
                          </div>
                        )}
                        {entry.description && (
                          <div className="text-[12px] text-zinc-400 whitespace-pre-wrap">
                            {entry.description}
                          </div>
                        )}
                      </div>
                    );
                  }
                  if (entry.kind === 'grid') {
                    return (
                      <div
                        key={idx}
                        className="rounded-2xl bg-[#14161D] border border-white/10 p-4 space-y-2.5 overflow-x-auto"
                      >
                        <div>
                          <div className="text-[13.5px] font-semibold text-zinc-100">
                            {formatQuestionHeading(entry.number, entry.title)}
                          </div>
                          {entry.description && (
                            <div className="text-[12px] text-zinc-400 mt-0.5">
                              {entry.description}
                            </div>
                          )}
                        </div>
                        <table className="w-full border-collapse text-[12px]">
                          <thead>
                            <tr className="border-b border-white/10">
                              <th className="py-1.5 pr-3 text-left text-zinc-400 font-medium">
                                รายการ
                              </th>
                              {entry.columns.map((c, ci) => (
                                <th
                                  key={ci}
                                  className="py-1.5 px-2 text-center text-zinc-300 font-medium whitespace-nowrap"
                                >
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {entry.rows.map((r, ri) => (
                              <tr key={ri} className="border-b border-white/[0.06]">
                                <td className="py-2 pr-3 text-zinc-200">{r}</td>
                                {entry.columns.map((_, ci) => (
                                  <td key={ci} className="py-2 px-2 text-center text-zinc-500">
                                    ○
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={idx}
                      className="rounded-2xl bg-[#14161D] border border-white/10 p-4 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[13.5px] font-semibold text-zinc-100">
                          {formatQuestionHeading(entry.number, entry.title)}
                          {entry.required && <span className="text-rose-400 ml-1">*</span>}
                        </div>
                        <span className="shrink-0 px-2 py-0.5 rounded-full bg-white/[0.06] text-zinc-400 text-[10.5px]">
                          {entry.questionType}
                        </span>
                      </div>
                      {entry.description && (
                        <div className="text-[12px] text-zinc-400">{entry.description}</div>
                      )}
                      {entry.options && entry.options.length > 0 && (
                        <ul className="space-y-1 pl-1 pt-0.5">
                          {entry.options.map((opt, oi) => (
                            <li key={oi} className="text-[12.5px] text-zinc-300 flex items-center gap-2">
                              <span className="text-violet-400 text-[11px]">○</span>
                              <span>{opt}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {entry.scaleRange && (
                        <div className="text-[12px] text-zinc-400 bg-white/[0.04] rounded-lg px-3 py-1.5 inline-block">
                          {entry.scaleRange}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            ) : formData.responses.length === 0 ? (
              <div className="py-16 text-center text-zinc-400 text-[13.5px]">
                ยังไม่มีคำตอบในแบบฟอร์มนี้
              </div>
            ) : (
              formData.responses.map((resp, rIdx) => (
                <div
                  key={resp.responseId}
                  className="rounded-2xl bg-[#14161D] border border-white/10 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.07]">
                    <span className="text-[13px] font-bold text-violet-300">
                      คำตอบที่ #{rIdx + 1}
                    </span>
                    <span className="text-[11.5px] text-zinc-400">
                      {resp.respondentEmail ? `${resp.respondentEmail} • ` : ''}
                      {resp.submittedAt}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {resp.answers.map((ans, ai) => (
                      <div key={ai} className="text-[12.5px]">
                        <div className="text-zinc-400">{ans.question}</div>
                        <div className="text-zinc-100 font-medium mt-0.5 break-words">
                          {ans.value}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : kind === 'doc' && docData ? (
          <div className="max-w-3xl mx-auto p-5 sm:p-8 space-y-3.5 text-zinc-200">
            {docData.blocks.length === 0 ? (
              <div className="py-16 text-center text-zinc-400 text-[13.5px]">เอกสารนี้ยังไม่มีข้อความ</div>
            ) : (
              docData.blocks.map((block, idx) => {
                if (block.kind === 'heading') {
                  const cls =
                    block.level === 1
                      ? 'text-xl font-bold text-white pt-3 pb-1 border-b border-white/10'
                      : block.level === 2
                      ? 'text-lg font-bold text-sky-200 pt-2'
                      : 'text-[15px] font-semibold text-zinc-100 pt-1';
                  return (
                    <h4 key={idx} className={cls}>
                      {block.text}
                    </h4>
                  );
                }
                if (block.kind === 'table') {
                  return (
                    <div key={idx} className="overflow-x-auto rounded-xl border border-white/15 my-2">
                      <table className="w-full border-collapse text-[12.5px]">
                        <tbody>
                          {block.rows.map((row, ri) => (
                            <tr
                              key={ri}
                              className={`border-b border-white/10 ${
                                ri === 0 ? 'bg-white/[0.06] font-semibold text-white' : ''
                              }`}
                            >
                              {row.map((cell, ci) => (
                                <td
                                  key={ci}
                                  className="px-3 py-2 border-r border-white/10 align-top whitespace-pre-wrap"
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                }
                return (
                  <p
                    key={idx}
                    className={`text-[13.5px] leading-relaxed whitespace-pre-wrap ${
                      block.isBullet ? 'pl-5 relative before:content-["•"] before:absolute before:left-1.5 before:text-sky-400' : ''
                    }`}
                  >
                    {block.text}
                  </p>
                );
              })
            )}
          </div>
        ) : kind === 'slides' && slidesData ? (
          slidesData.slides.length === 0 ? (
            <div className="h-full flex items-center justify-center text-zinc-400 text-[13.5px]">
              ไม่พบสไลด์ในไฟล์นี้
            </div>
          ) : (() => {
            const activeSlide = slidesData.slides[Math.min(slideIdx, slidesData.slides.length - 1)];
            return (
              <div className="h-full flex flex-col p-4 sm:p-6 gap-4">
                <div className="flex-1 flex items-center justify-center min-h-0">
                  <div className="relative w-full max-w-3xl aspect-[16/9] rounded-2xl bg-[#161922] border border-amber-400/25 shadow-2xl p-6 sm:p-8 overflow-auto flex flex-col gap-3">
                    <span className="text-[11px] font-bold text-amber-300/90 uppercase tracking-wide">
                      สไลด์ที่ {activeSlide.index} / {slidesData.slides.length}
                    </span>
                    {activeSlide.texts.map((t, ti) => (
                      <div
                        key={ti}
                        className={
                          ti === 0
                            ? 'text-lg sm:text-2xl font-bold text-white whitespace-pre-wrap leading-snug'
                            : 'text-[13.5px] sm:text-[15px] text-zinc-200 whitespace-pre-wrap leading-relaxed'
                        }
                      >
                        {t}
                      </div>
                    ))}
                    {activeSlide.tables.map((tbl, ti) => (
                      <div key={ti} className="overflow-x-auto rounded-lg border border-white/15">
                        <table className="w-full border-collapse text-[12px]">
                          <tbody>
                            {tbl.map((row, ri) => (
                              <tr key={ri} className="border-b border-white/10">
                                {row.map((cell, ci) => (
                                  <td
                                    key={ci}
                                    className="px-2.5 py-1.5 border-r border-white/10 text-zinc-200"
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                    {activeSlide.texts.length === 0 && activeSlide.tables.length === 0 && (
                      <div className="flex-1 flex items-center justify-center text-zinc-500 text-[13px]">
                        (สไลด์นี้เป็นรูปภาพ/กราฟิก — กดเปิดใน Google Slides เพื่อดูฉบับเต็ม)
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={slideIdx <= 0}
                    onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                    className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white disabled:opacity-30"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <div className="flex items-center gap-1.5 overflow-x-auto max-w-full py-0.5">
                    {slidesData.slides.map((s, idx) => (
                      <button
                        key={s.objectId}
                        type="button"
                        onClick={() => setSlideIdx(idx)}
                        className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold border transition-colors ${
                          idx === slideIdx
                            ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                            : 'bg-white/[0.05] border-white/10 text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {s.index}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={slideIdx >= slidesData.slides.length - 1}
                    onClick={() =>
                      setSlideIdx((i) => Math.min(slidesData.slides.length - 1, i + 1))
                    }
                    className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white disabled:opacity-30"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })()
        ) : null}
      </div>
    </div>
  );
}
