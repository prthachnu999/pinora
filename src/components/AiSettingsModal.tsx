import React, { useEffect, useState } from 'react';
import {
  X,
  Sparkles,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODELS,
  fetchAvailableGeminiModels,
  getGeminiApiKey,
  getGeminiModel,
  saveGeminiApiKey,
  saveGeminiModel,
  testGeminiConnection,
  type GeminiModelOption,
} from '../services/geminiAiService';

interface AiSettingsModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

export const AiSettingsModal: React.FC<AiSettingsModalProps> = ({
  open,
  onClose,
  onSaved,
}) => {
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(DEFAULT_GEMINI_MODEL);
  const [liveModels, setLiveModels] = useState<GeminiModelOption[] | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setApiKey(getGeminiApiKey());
    setModel(getGeminiModel());
    setLiveModels(null);
    setShowKey(false);
    setTestResult(null);
  }, [open]);

  if (!open) return null;

  const modelChoices = liveModels && liveModels.length > 0 ? liveModels : GEMINI_MODELS;

  const handleFetchModels = async () => {
    setLoadingModels(true);
    setTestResult(null);
    const res = await fetchAvailableGeminiModels(apiKey);
    setLoadingModels(false);
    if (res.ok && res.models.length > 0) {
      setLiveModels(res.models);
      if (!res.models.some((m) => m.id === model)) {
        const preferred =
          res.models.find((m) => m.id.includes('flash') && !m.id.includes('lite')) || res.models[0];
        setModel(preferred.id);
      }
      setTestResult({
        ok: true,
        message: `ดึงรายชื่อโมเดลจริงจากคีย์ของคุณได้ ${res.models.length} รุ่นแล้ว`,
      });
    } else {
      setTestResult({
        ok: false,
        message: res.error || 'ไม่พบโมเดลที่รองรับในคีย์นี้',
      });
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveGeminiApiKey(apiKey);
    saveGeminiModel(model);
    onSaved?.();
    onClose();
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testGeminiConnection(apiKey, model);
    if (res.ok && res.models && res.models.length > 0) {
      setLiveModels(res.models);
      if (!res.models.some((m) => m.id === model)) {
        const preferred =
          res.models.find((m) => m.id.includes('flash') && !m.id.includes('lite')) || res.models[0];
        setModel(preferred.id);
      }
    }
    setTestResult({ ok: res.ok, message: res.message });
    setTesting(false);
  };

  const handleClear = () => {
    setApiKey('');
    saveGeminiApiKey('');
    setTestResult(null);
    onSaved?.();
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-md flex items-center justify-center p-4 overscroll-none"
      role="dialog"
      aria-modal="true"
      aria-label="ตั้งค่า Pinora AI"
      onClick={onClose}
    >
      <form
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl bg-[#121318] border border-white/15 shadow-2xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-300 flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-[16px] font-bold text-white">ตั้งค่า Pinora AI (BYOK)</h3>
              <p className="text-[11.5px] text-zinc-400">
                ใช้ Gemini API Key ของคุณเอง ถอดเสียง สรุปคลิป OCR และสรุปเอกสาร
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-2xl bg-sky-500/[0.08] border border-sky-400/20 p-3 text-[12px] text-sky-100/90 space-y-1.5">
          <p>
            API Key จะถูกเก็บไว้เฉพาะในเบราว์เซอร์เครื่องนี้เท่านั้น (ไม่ส่งขึ้นฐานข้อมูลกลาง และไม่ติดไปกับลิงก์แชร์)
          </p>
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 font-semibold underline underline-offset-2"
          >
            สร้าง Gemini API Key ฟรีที่ Google AI Studio
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div>
          <label className="block text-[12.5px] font-medium text-zinc-300 mb-1.5">
            Gemini API Key
          </label>
          <div className="relative">
            <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                setTestResult(null);
              }}
              placeholder="AIzaSy..."
              autoComplete="off"
              className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-zinc-950/90 border border-white/15 text-zinc-100 placeholder:text-zinc-600 text-[13px] font-mono focus:outline-none focus:ring-2 focus:ring-sky-400/40"
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              aria-label={showKey ? 'ซ่อน API Key' : 'แสดง API Key'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white"
            >
              {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label className="text-[12.5px] font-medium text-zinc-300">
              รุ่นโมเดล Gemini {liveModels ? `(${liveModels.length} รุ่นจากคีย์จริง)` : ''}
            </label>
            <button
              type="button"
              disabled={loadingModels || !apiKey.trim()}
              onClick={() => void handleFetchModels()}
              className="text-[11px] text-sky-300 hover:text-sky-200 inline-flex items-center gap-1 disabled:opacity-40"
              title="ดึงรายชื่อโมเดลจริงที่ใช้งานได้จาก API Key ของคุณ"
            >
              <RefreshCw className={`w-3 h-3 ${loadingModels ? 'animate-spin' : ''}`} />
              ดึงรุ่นจริงจากคีย์
            </button>
          </div>
          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
            {modelChoices.map((m) => {
              const selected = model === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setModel(m.id)}
                  className={`w-full text-left px-3.5 py-2 rounded-xl border transition-all ${
                    selected
                      ? 'bg-sky-500/15 border-sky-400/45 text-white'
                      : 'bg-white/[0.03] border-white/10 text-zinc-300 hover:bg-white/[0.07]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold truncate">{m.label}</span>
                    <span className="text-[10px] font-mono text-zinc-400 shrink-0">{m.id}</span>
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5 line-clamp-1">{m.desc}</div>
                </button>
              );
            })}
          </div>
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="หรือพิมพ์รหัสโมเดลเอง เช่น gemini-3.8-flash"
            className="mt-2 w-full px-3 py-1.5 rounded-xl bg-zinc-950/90 border border-white/10 text-zinc-200 placeholder:text-zinc-600 text-[11.5px] font-mono focus:outline-none focus:ring-2 focus:ring-sky-400/40"
          />
        </div>

        {testResult && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-[12px] flex items-start gap-2 border ${
              testResult.ok
                ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                : 'bg-rose-500/15 border-rose-400/30 text-rose-200'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="break-words">{testResult.message}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={testing || !apiKey.trim()}
              onClick={() => void handleTest()}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-zinc-100 text-[12px] font-medium inline-flex items-center gap-1.5 disabled:opacity-45"
            >
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              ทดสอบคีย์
            </button>
            {apiKey.trim() && (
              <button
                type="button"
                onClick={handleClear}
                title="ลบ API Key ออกจากเครื่องนี้"
                className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl text-[12.5px] text-zinc-300 hover:bg-white/10"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[12.5px] font-semibold"
            >
              บันทึก
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
