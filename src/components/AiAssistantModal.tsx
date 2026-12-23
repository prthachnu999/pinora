import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Sparkles,
  Loader2,
  Copy,
  FilePlus2,
  Settings,
  Send,
  AlertCircle,
  CheckCircle2,
  RotateCcw,
} from 'lucide-react';
import type { SavedItem } from '../types/pinora';
import {
  cleanupGeminiUploadedFile,
  getAiPresetsForMedia,
  getGeminiApiKey,
  getGeminiModel,
  runGeminiAnalysis,
  type AiPresetOption,
  type GeminiChatMessage,
} from '../services/geminiAiService';
import { MarkdownPreview } from './MarkdownPreview';

interface AiAssistantModalProps {
  open: boolean;
  item: SavedItem;
  mediaKind: 'audio' | 'video' | 'image' | 'pdf' | 'text' | 'note' | 'link';
  mediaUrl: string | null;
  youtubeUrl?: string | null;
  webUrl?: string | null;
  textContent?: string | null;
  onClose: () => void;
  onCopy: (text: string, label?: string) => void;
  onOpenSettings: () => void;
  onSaveMarkdownResult?: (title: string, markdown: string, sourceItem: SavedItem) => Promise<void> | void;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'model';
  displayPrompt?: string;
  text: string;
  usedModel?: string;
  suffix?: string;
  saved?: boolean;
}

export const AiAssistantModal: React.FC<AiAssistantModalProps> = ({
  open,
  item,
  mediaKind,
  mediaUrl,
  youtubeUrl,
  webUrl,
  textContent,
  onClose,
  onCopy,
  onOpenSettings,
  onSaveMarkdownResult,
}) => {
  const presets = getAiPresetsForMedia(mediaKind);
  const [customPrompt, setCustomPrompt] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [running, setRunning] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [viewMode, setViewMode] = useState<'preview' | 'raw'>('preview');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedReq, setLastFailedReq] = useState<{
    prompt: string;
    label: string;
    suffix: string;
  } | null>(null);
  const [savingTurnId, setSavingTurnId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const uploadedFileRef = useRef<{ uri: string; name: string; mimeType: string } | null>(null);
  const cachedBlobRef = useRef<Blob | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Cleanup uploaded temporary Gemini file when switching item or closing modal
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
      if (uploadedFileRef.current) {
        const toDelete = uploadedFileRef.current.name;
        uploadedFileRef.current = null;
        void cleanupGeminiUploadedFile(toDelete);
      }
      cachedBlobRef.current = null;
    };
  }, [item.id]);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      return;
    }
    setErrorMsg(null);
  }, [open, item.id]);

  useEffect(() => {
    if (scrollRef.current && turns.length > 0) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [turns, running]);

  if (!open) return null;

  const hasKey = Boolean(getGeminiApiKey());
  const currentModel = getGeminiModel();

  const handleResetChat = () => {
    abortRef.current?.abort();
    setTurns([]);
    setErrorMsg(null);
    setLastFailedReq(null);
    setCustomPrompt('');
  };

  const executePrompt = async (promptText: string, displayLabel: string, suffix: string) => {
    const key = getGeminiApiKey();
    if (!key) {
      onOpenSettings();
      return;
    }
    const cleanPrompt = promptText.trim();
    if (!cleanPrompt || running) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setRunning(true);
    setErrorMsg(null);
    setLastFailedReq(null);
    setStatusMsg('กำลังเตรียมข้อมูล...');
    setProgressPct(5);

    const history: GeminiChatMessage[] = turns.map((t) => ({
      role: t.role,
      text: t.text,
    }));

    try {
      let blob: Blob | null = cachedBlobRef.current;
      let resolvedText: string | undefined;

      if (youtubeUrl) {
        // Direct YouTube URL analysis via Gemini native support
      } else if (mediaKind === 'link') {
        resolvedText = [item.title, item.subtitle, item.content].filter(Boolean).join('\n\n');
      } else if (mediaKind === 'note') {
        resolvedText = item.content || item.subtitle || item.title;
      } else if (mediaKind === 'text' && textContent) {
        resolvedText = textContent;
      } else if (!uploadedFileRef.current && !blob && mediaUrl) {
        setStatusMsg('กำลังอ่านไฟล์สื่อจากเครื่อง...');
        const res = await fetch(mediaUrl, { signal: controller.signal });
        if (!res.ok) throw new Error('ไม่สามารถอ่านไฟล์สื่อได้');
        blob = await res.blob();
        cachedBlobRef.current = blob;
      } else if (!uploadedFileRef.current && !blob) {
        throw new Error('ไม่พบข้อมูลไฟล์สำหรับส่งให้ AI วิเคราะห์');
      }

      const result = await runGeminiAnalysis({
        prompt: cleanPrompt,
        history,
        blob,
        mimeType: item.mimeType || blob?.type || undefined,
        displayName: item.fileName || item.title,
        textContent: resolvedText,
        youtubeUrl,
        webUrl: mediaKind === 'link' ? webUrl || item.url : undefined,
        reusableFile: uploadedFileRef.current,
        keepUploadedFile: true,
        apiKey: key,
        model: currentModel,
        signal: controller.signal,
        onStatus: (msg, pct) => {
          setStatusMsg(msg);
          if (pct !== undefined) setProgressPct(pct);
        },
      });

      if (result.uploadedFile) {
        uploadedFileRef.current = result.uploadedFile;
      }

      const now = Date.now().toString(36);
      setTurns((prev) => [
        ...prev,
        {
          id: `u_${now}`,
          role: 'user',
          displayPrompt: displayLabel,
          text: cleanPrompt,
        },
        {
          id: `m_${now}`,
          role: 'model',
          text: result.text,
          usedModel: result.usedModel,
          suffix,
        },
      ]);
      setCustomPrompt('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดระหว่างเรียก AI';
      if (msg === 'NO_GEMINI_KEY') {
        onOpenSettings();
      } else if (msg !== 'ยกเลิกการทำงานแล้ว') {
        setErrorMsg(msg);
        setLastFailedReq({ prompt: cleanPrompt, label: displayLabel, suffix });
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const handleSaveTurnAsMarkdown = async (turn: ChatTurn) => {
    if (!onSaveMarkdownResult || savingTurnId) return;
    setSavingTurnId(turn.id);
    try {
      const baseName = item.title.replace(/\.[^.]+$/, '').trim() || 'Pinora';
      const mdTitle = `${baseName} (${turn.suffix || 'สรุป AI'}).md`;
      await onSaveMarkdownResult(mdTitle, turn.text, item);
      setTurns((prev) => prev.map((t) => (t.id === turn.id ? { ...t, saved: true } : t)));
    } finally {
      setSavingTurnId(null);
    }
  };

  return (
    <div
      data-viewer-ui="true"
      onClick={onClose}
      className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overscroll-none"
      role="dialog"
      aria-modal="true"
      aria-label="Pinora AI วิเคราะห์สื่อ"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[90dvh] rounded-3xl bg-[#121318] border border-white/15 shadow-2xl flex flex-col overflow-hidden select-text"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-white/10 bg-black/30 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-300 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[14.5px] font-bold text-white truncate">
                Pinora AI • {item.title}
              </h3>
              <p className="text-[11px] text-zinc-400 truncate">
                โมเดล: {currentModel}
                {item.fileSizeMB ? ` • ${item.fileSizeMB.toFixed(2)} MB` : ''}
                {turns.length > 0 ? ` • ถามต่อได้ทันที` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {turns.length > 0 && (
              <button
                type="button"
                onClick={handleResetChat}
                title="เริ่มบทสนทนาใหม่"
                className="px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/15 text-zinc-300 text-[11.5px] font-medium inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">เริ่มใหม่</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenSettings}
              title="ตั้งค่า Gemini API Key"
              className="px-2.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-zinc-200 text-[11.5px] font-medium inline-flex items-center gap-1.5"
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">ตั้งค่า Key</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Conversation Body */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {!hasKey ? (
            <div className="rounded-2xl bg-sky-500/[0.08] border border-sky-400/25 p-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-400/30 text-sky-300 flex items-center justify-center mx-auto">
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-[15px] font-bold text-white">ยังไม่ได้ใส่ Gemini API Key</h4>
                <p className="text-[12.5px] text-zinc-300 max-w-md mx-auto">
                  ใส่ Gemini API Key ของคุณเอง (ฟรีจาก Google AI Studio) เพื่อถอดเสียง สรุปคลิป อ่านข้อความจากรูป/PDF และถาม-ตอบต่อเกี่ยวกับไฟล์นี้ได้ทันที
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenSettings}
                className="px-5 py-2.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[13px] font-semibold inline-flex items-center gap-2"
              >
                <Settings className="w-4 h-4" />
                ตั้งค่า Gemini API Key
              </button>
            </div>
          ) : (
            <>
              {/* Quick Presets (shown prominently before first turn, compact chip bar after) */}
              <div className="space-y-2">
                {turns.length === 0 && (
                  <p className="text-[12px] font-medium text-zinc-400">
                    เลือกคำสั่งด่วนสำหรับไฟล์นี้ หรือพิมพ์ถามด้านล่างได้เลย:
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {presets.map((p: AiPresetOption) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={running}
                      onClick={() => void executePrompt(p.prompt, p.label, p.fileSuffix)}
                      className="px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-100 text-[12.5px] font-medium inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-sky-300" />
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Conversation Turns */}
              {turns.map((turn) =>
                turn.role === 'user' ? (
                  <div key={turn.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-sky-500/20 border border-sky-400/30 px-3.5 py-2 text-[13px] text-sky-100">
                      {turn.displayPrompt || turn.text}
                    </div>
                  </div>
                ) : (
                  <div
                    key={turn.id}
                    className="rounded-2xl bg-black/40 border border-white/10 overflow-hidden"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-white/10 bg-white/[0.03]">
                      <div className="flex items-center gap-2">
                        <div className="inline-flex items-center rounded-lg bg-white/[0.06] border border-white/10 p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setViewMode('preview')}
                            className={`px-2 py-0.5 rounded-md font-medium ${
                              viewMode === 'preview'
                                ? 'bg-white text-zinc-950 font-semibold'
                                : 'text-zinc-300 hover:text-white'
                            }`}
                          >
                            Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => setViewMode('raw')}
                            className={`px-2 py-0.5 rounded-md font-medium ${
                              viewMode === 'raw'
                                ? 'bg-white text-zinc-950 font-semibold'
                                : 'text-zinc-300 hover:text-white'
                            }`}
                          >
                            Raw
                          </button>
                        </div>
                        {turn.usedModel && (
                          <span className="text-[10.5px] font-mono text-zinc-500 hidden sm:inline">
                            {turn.usedModel}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onCopy(turn.text, 'คัดลอกคำตอบ AI แล้ว')}
                          className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-100 text-[11px] font-medium inline-flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3" />
                          คัดลอก
                        </button>
                        {onSaveMarkdownResult && (
                          <button
                            type="button"
                            disabled={savingTurnId === turn.id || Boolean(turn.saved)}
                            onClick={() => void handleSaveTurnAsMarkdown(turn)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                              turn.saved
                                ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200'
                                : 'bg-white text-zinc-950 hover:bg-zinc-200'
                            }`}
                          >
                            {savingTurnId === turn.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : turn.saved ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <FilePlus2 className="w-3 h-3" />
                            )}
                            {turn.saved ? 'บันทึกแล้ว' : 'บันทึกเป็น .md'}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="p-4 sm:p-5">
                      {viewMode === 'preview' ? (
                        <MarkdownPreview content={turn.text} onCopy={onCopy} />
                      ) : (
                        <pre className="text-[12.5px] text-zinc-200 font-mono whitespace-pre-wrap break-words leading-relaxed">
                          {turn.text}
                        </pre>
                      )}
                    </div>
                  </div>
                )
              )}

              {/* Progress Box */}
              {running && (
                <div className="rounded-2xl bg-white/[0.04] border border-sky-400/25 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[12.5px]">
                    <span className="flex items-center gap-2 text-sky-200 font-medium">
                      <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                      {statusMsg || 'กำลังประมวลผล...'}
                    </span>
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="text-[11.5px] text-rose-300 hover:text-rose-200 underline"
                    >
                      ยกเลิก
                    </button>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-sky-400 transition-all duration-300"
                      style={{ width: `${Math.max(5, progressPct)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Error + Retry Button */}
              {errorMsg && (
                <div className="rounded-2xl bg-rose-500/15 border border-rose-400/30 p-3.5 text-[12.5px] text-rose-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="break-words">{errorMsg}</span>
                  </div>
                  {lastFailedReq && (
                    <button
                      type="button"
                      onClick={() =>
                        void executePrompt(
                          lastFailedReq.prompt,
                          lastFailedReq.label,
                          lastFailedReq.suffix
                        )
                      }
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-[11.5px] font-semibold inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> ลองใหม่
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Bottom Follow-Up Chat Input */}
        {hasKey && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void executePrompt(customPrompt, customPrompt.trim(), 'ถามตอบ AI');
            }}
            className="px-4 sm:px-5 py-3 border-t border-white/10 bg-black/35 flex gap-2 shrink-0"
          >
            <input
              type="text"
              value={customPrompt}
              disabled={running}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder={
                turns.length > 0
                  ? 'ถามต่อจากคำตอบด้านบนได้เลย เช่น ขยายข้อ 2, แปลเป็นอังกฤษ, ทำเป็นตาราง...'
                  : 'พิมพ์คำถามหรือคำสั่งเอง เช่น แปลเป็นอังกฤษ, สร้างตาราง SWOT จากไฟล์นี้...'
              }
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-500 text-[13px] focus:outline-none focus:ring-2 focus:ring-sky-400/40 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={running || !customPrompt.trim()}
              className="px-4 py-2.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[12.5px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              {turns.length > 0 ? 'ถามต่อ' : 'ส่งคำสั่ง'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
