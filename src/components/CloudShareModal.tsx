import React, { useEffect, useState } from 'react';
import {
  X,
  Share2,
  Link2,
  Copy,
  Check,
  Lock,
  Clock,
  Eye,
  Download,
  ShieldBan,
  ShieldCheck,
  Trash2,
  Users,
  Loader2,
  AlertTriangle,
  Smartphone,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import type { SavedItem } from '../types/pinora';
import {
  buildShareLinkUrl,
  createCloudShare,
  deleteCloudShare,
  getShareViewLogs,
  isSchemaMissingError,
  listMyCloudShares,
  toggleShareActive,
  updateShareBlockedEmails,
  type CloudShareRecord,
  type CloudShareViewLog,
  type ShareKind,
} from '../services/cloudShareService';

export interface ShareDraftTarget {
  kind: ShareKind;
  title: string;
  items: SavedItem[];
  hasRealFiles: boolean;
}

interface CloudShareModalProps {
  open: boolean;
  initialTab?: 'create' | 'manage';
  target: ShareDraftTarget | null;
  authUserId?: string;
  authUserName: string;
  onRequireLogin: () => void;
  onNativeShare: (target: ShareDraftTarget) => Promise<void>;
  onExtractItemFiles: (item: SavedItem) => Promise<File[]>;
  onToast: (msg: string) => void;
  onClose: () => void;
}

function formatThaiDateTime(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('th-TH', {
      day: '2-digit',
      month: 'short',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const CloudShareModal: React.FC<CloudShareModalProps> = ({
  open,
  initialTab = 'create',
  target,
  authUserId,
  authUserName,
  onRequireLogin,
  onNativeShare,
  onExtractItemFiles,
  onToast,
  onClose,
}) => {
  const [tab, setTab] = useState<'create' | 'manage'>(initialTab);
  const [shareTitle, setShareTitle] = useState('');
  const [allowDownload, setAllowDownload] = useState(true);
  const [requireLogin, setRequireLogin] = useState(false);
  const [includeFiles, setIncludeFiles] = useState(true);
  const [passcode, setPasscode] = useState('');
  const [expiresHours, setExpiresHours] = useState<string>('168'); // 7 days default

  const [creating, setCreating] = useState(false);
  const [createProgress, setCreateProgress] = useState('');
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [schemaMissing, setSchemaMissing] = useState(false);

  const [shares, setShares] = useState<CloudShareRecord[]>([]);
  const [loadingShares, setLoadingShares] = useState(false);
  const [selectedShareForLogs, setSelectedShareForLogs] = useState<CloudShareRecord | null>(null);
  const [viewLogs, setViewLogs] = useState<CloudShareViewLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab(target ? initialTab : 'manage');
    setShareTitle(target?.title || '');
    setIncludeFiles(Boolean(target?.hasRealFiles));
    setAllowDownload(true);
    setRequireLogin(false);
    setPasscode('');
    setExpiresHours('168');
    setCreatedUrl(null);
    setCreateProgress('');
    setSelectedShareForLogs(null);
    setViewLogs([]);
    setSchemaMissing(false);
  }, [open, initialTab, target]);

  const loadShares = async () => {
    if (!authUserId) return;
    setLoadingShares(true);
    try {
      const list = await listMyCloudShares(authUserId);
      setShares(list);
      setSchemaMissing(false);
    } catch (err) {
      if (isSchemaMissingError(err)) {
        setSchemaMissing(true);
      } else {
        onToast('โหลดรายการลิงก์แชร์ไม่สำเร็จ');
      }
    } finally {
      setLoadingShares(false);
    }
  };

  useEffect(() => {
    if (open && tab === 'manage' && authUserId) {
      void loadShares();
    }
  }, [open, tab, authUserId]);

  if (!open) return null;

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      onToast('คัดลอกลิงก์แชร์แล้ว');
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      onToast('ไม่สามารถคัดลอกลิงก์ได้');
    }
  };

  const handleCreateCloudLink = async () => {
    if (!authUserId) {
      onRequireLogin();
      return;
    }
    if (!target || target.items.length === 0) return;

    setCreating(true);
    setCreateProgress('กำลังเตรียมข้อมูล...');
    try {
      const hrs = expiresHours === 'never' ? null : Number(expiresHours);
      const res = await createCloudShare({
        ownerId: authUserId,
        ownerName: authUserName,
        title: shareTitle.trim() || target.title || 'รายการจาก Pinora',
        kind: target.kind,
        items: target.items,
        allowDownload,
        requireLogin,
        passcode: passcode.trim() || undefined,
        expiresInHours: hrs,
        includeFiles: target.hasRealFiles && includeFiles,
        extractItemFiles: onExtractItemFiles,
        onProgress: (msg) => setCreateProgress(msg),
      });
      setCreatedUrl(res.shareUrl);
      setSchemaMissing(false);
      if (res.skippedLarge > 0) {
        onToast(`สร้างลิงก์แชร์แล้ว (ข้าม ${res.skippedLarge} ไฟล์ที่ใหญ่เกิน 45 MB)`);
      } else {
        onToast('สร้างลิงก์แชร์ออนไลน์เรียบร้อย');
      }
    } catch (err) {
      if (isSchemaMissingError(err)) {
        setSchemaMissing(true);
        onToast('ยังไม่ได้รัน SQL ตารางแชร์ใน Supabase (ดูวิธีด้านล่าง)');
      } else {
        onToast('ไม่สามารถสร้างลิงก์แชร์ได้ กรุณาลองใหม่');
      }
    } finally {
      setCreating(false);
      setCreateProgress('');
    }
  };

  const openLogsForShare = async (share: CloudShareRecord) => {
    setSelectedShareForLogs(share);
    setLoadingLogs(true);
    try {
      const logs = await getShareViewLogs(share.id);
      setViewLogs(logs);
    } catch {
      onToast('โหลดประวัติการเปิดดูไม่สำเร็จ');
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleToggleActive = async (share: CloudShareRecord) => {
    const next = !share.is_active;
    try {
      await toggleShareActive(share.id, next);
      setShares((prev) => prev.map((s) => (s.id === share.id ? { ...s, is_active: next } : s)));
      if (selectedShareForLogs?.id === share.id) {
        setSelectedShareForLogs({ ...share, is_active: next });
      }
      onToast(next ? 'เปิดสิทธิ์ลิงก์แชร์อีกครั้งแล้ว' : 'ปิดสิทธิ์ลิงก์แชร์แล้ว (คนอื่นจะเปิดไม่ได้ทันที)');
    } catch {
      onToast('เปลี่ยนสถานะลิงก์ไม่สำเร็จ');
    }
  };

  const handleDeleteShare = async (share: CloudShareRecord) => {
    try {
      await deleteCloudShare(share);
      setShares((prev) => prev.filter((s) => s.id !== share.id));
      if (selectedShareForLogs?.id === share.id) {
        setSelectedShareForLogs(null);
      }
      onToast('ลบลิงก์แชร์ถาวรแล้ว');
    } catch {
      onToast('ลบลิงก์แชร์ไม่สำเร็จ');
    }
  };

  const handleToggleBlockEmail = async (share: CloudShareRecord, email: string) => {
    const lower = email.toLowerCase();
    const exists = (share.blocked_emails || []).some((e) => e.toLowerCase() === lower);
    const nextList = exists
      ? (share.blocked_emails || []).filter((e) => e.toLowerCase() !== lower)
      : [...(share.blocked_emails || []), lower];
    try {
      await updateShareBlockedEmails(share.id, nextList);
      setShares((prev) =>
        prev.map((s) => (s.id === share.id ? { ...s, blocked_emails: nextList } : s))
      );
      if (selectedShareForLogs?.id === share.id) {
        setSelectedShareForLogs({ ...share, blocked_emails: nextList });
      }
      onToast(exists ? `ปลดบล็อก ${email} แล้ว` : `ถอนสิทธิ์และบล็อก ${email} แล้ว`);
    } catch {
      onToast('อัปเดตรายชื่อที่บล็อกไม่สำเร็จ');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[105] bg-black/65 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overscroll-none"
      role="dialog"
      aria-modal="true"
      aria-label="ระบบแชร์ Pinora"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90dvh] rounded-3xl bg-[#121318] border border-white/15 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <Share2 className="w-4.5 h-4.5 text-white" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[15.5px] font-bold text-white truncate">ระบบแชร์ Pinora</h3>
              <p className="text-[11.5px] text-zinc-400 truncate">
                แชร์ส่งตรงเข้าแอปอื่น หรือสร้างลิงก์ออนไลน์ที่คุมสิทธิ์และดูคนเปิดดูได้
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างแชร์"
            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-white/[0.07] flex items-center gap-2 shrink-0">
          {target && (
            <button
              type="button"
              onClick={() => setTab('create')}
              className={`px-3.5 py-1.5 rounded-xl text-[12.5px] font-semibold transition-colors ${
                tab === 'create'
                  ? 'bg-white text-zinc-950'
                  : 'bg-white/[0.05] text-zinc-300 hover:bg-white/10'
              }`}
            >
              แชร์รายการนี้
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('manage')}
            className={`px-3.5 py-1.5 rounded-xl text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-colors ${
              tab === 'manage'
                ? 'bg-white text-zinc-950'
                : 'bg-white/[0.05] text-zinc-300 hover:bg-white/10'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            จัดการลิงก์ &amp; ดูคนเปิดดู
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 overscroll-contain">
          {schemaMissing && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/30 p-4 text-[12px] text-amber-200 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                ยังไม่ได้เปิดใช้งานตารางแชร์บน Supabase
              </div>
              <p className="text-amber-200/90 leading-relaxed">
                กรุณานำคำสั่ง SQL ส่วนที่ 4 ในไฟล์ <code className="px-1.5 py-0.5 rounded bg-black/40">supabase-schema.sql</code> ไปรันใน Supabase Dashboard → SQL Editor ครั้งเดียว เพื่อเปิดใช้ระบบลิงก์แชร์ออนไลน์และบันทึกประวัติคนเปิดดูครับ
              </p>
            </div>
          )}

          {tab === 'create' && target && (
            <>
              {/* Quick Native Share Card */}
              <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
                    <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>แชร์ส่งตรงเข้าแอปอื่น (LINE / AirDrop / Messenger)</span>
                  </div>
                  <p className="text-[11.5px] text-zinc-400">
                    ส่งไฟล์หรือลิงก์ตรงจากเครื่องทันที ไม่สร้างลิงก์ออนไลน์ (เป็นส่วนตัว 100%)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onNativeShare(target)}
                  className="px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-200 text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                >
                  <Share2 className="w-3.5 h-3.5" /> แชร์ตรงทันที
                </button>
              </div>

              {/* Cloud Share Link Builder */}
              <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-[13.5px] font-bold text-white">
                      <Link2 className="w-4 h-4 text-cyan-400" />
                      <span>สร้างลิงก์แชร์ออนไลน์ (คุมสิทธิ์ &amp; ดูคนเปิดดูได้)</span>
                    </div>
                    <p className="text-[11.5px] text-zinc-400 mt-0.5">
                      กำลังแชร์: <span className="text-zinc-200 font-medium">{target.title}</span> ({target.items.length} รายการ)
                    </p>
                  </div>
                </div>

                {!authUserId ? (
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 p-4 text-center space-y-2.5">
                    <p className="text-[12.5px] text-zinc-300">
                      กรุณาล็อกอินด้วย Google ก่อน เพื่อสร้างลิงก์แชร์ออนไลน์และจัดการสิทธิ์ย้อนหลัง
                    </p>
                    <button
                      type="button"
                      onClick={onRequireLogin}
                      className="px-4 py-2 rounded-xl bg-white text-zinc-950 font-semibold text-[12.5px] hover:bg-zinc-200 transition-colors"
                    >
                      ล็อกอินด้วย Google
                    </button>
                  </div>
                ) : createdUrl ? (
                  <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 p-4 space-y-3">
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-emerald-300">
                      <ShieldCheck className="w-4 h-4" /> สร้างลิงก์แชร์สำเร็จแล้ว!
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={createdUrl}
                        className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-[12px] text-zinc-100 font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => void copyText(createdUrl, 'created')}
                        className="px-3.5 py-2 rounded-xl bg-white text-zinc-950 font-semibold text-[12px] inline-flex items-center gap-1.5 hover:bg-zinc-200 shrink-0"
                      >
                        {copiedId === 'created' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId === 'created' ? 'คัดลอกแล้ว' : 'คัดลอก'}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <a
                        href={createdUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-[12px] text-zinc-200 inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> ทดลองเปิดลิงก์
                      </a>
                      <button
                        type="button"
                        onClick={() => setTab('manage')}
                        className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 text-[12px] text-zinc-200 inline-flex items-center gap-1.5"
                      >
                        <Users className="w-3.5 h-3.5" /> ไปหน้าจัดการสิทธิ์ &amp; ดูคนเปิดดู
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    <div>
                      <label className="text-[11.5px] text-zinc-400 block mb-1">ชื่อหัวข้อที่แสดงบนหน้าแชร์</label>
                      <input
                        type="text"
                        value={shareTitle}
                        onChange={(e) => setShareTitle(e.target.value)}
                        placeholder="ตั้งชื่อลิงก์แชร์..."
                        className="w-full px-3 py-2 rounded-xl bg-black/35 border border-white/15 text-[13px] text-white focus:outline-none focus:border-white/35"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="flex items-start gap-2.5 p-3 rounded-xl bg-black/25 border border-white/10 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowDownload}
                          onChange={(e) => setAllowDownload(e.target.checked)}
                          className="mt-0.5 accent-white"
                        />
                        <div className="text-[12px]">
                          <div className="font-semibold text-zinc-100 flex items-center gap-1.5">
                            <Download className="w-3.5 h-3.5 text-zinc-300" /> อนุญาตให้ดาวน์โหลดไฟล์
                          </div>
                          <div className="text-[11px] text-zinc-400">ถ้าปิดไว้จะเป็นโหมดดูอย่างเดียว</div>
                        </div>
                      </label>

                      <label className="flex items-start gap-2.5 p-3 rounded-xl bg-black/25 border border-white/10 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={requireLogin}
                          onChange={(e) => setRequireLogin(e.target.checked)}
                          className="mt-0.5 accent-white"
                        />
                        <div className="text-[12px]">
                          <div className="font-semibold text-zinc-100 flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-cyan-300" /> บังคับล็อกอิน Google ก่อนดู
                          </div>
                          <div className="text-[11px] text-zinc-400">เห็นชื่อ+อีเมลคนเปิดดู และบล็อกรายคนได้</div>
                        </div>
                      </label>
                    </div>

                    {target.hasRealFiles && (
                      <label className="flex items-start gap-2.5 p-3 rounded-xl bg-black/25 border border-white/10 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeFiles}
                          onChange={(e) => setIncludeFiles(e.target.checked)}
                          className="mt-0.5 accent-white"
                        />
                        <div className="text-[12px]">
                          <div className="font-semibold text-zinc-100">แนบสำเนาไฟล์จริงไปกับลิงก์ (สูงสุด 45 MB/ไฟล์)</div>
                          <div className="text-[11px] text-zinc-400">
                            เพื่อให้คนรับเปิดดูไฟล์ได้โดยไม่ต้องเปิดสิทธิ์ Google Drive ส่วนตัวของคุณ
                          </div>
                        </div>
                      </label>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11.5px] text-zinc-400 flex items-center gap-1.5 mb-1">
                          <Lock className="w-3.5 h-3.5" /> รหัสผ่านเข้าดู (ไม่บังคับ)
                        </label>
                        <input
                          type="password"
                          value={passcode}
                          onChange={(e) => setPasscode(e.target.value)}
                          placeholder="เว้นว่างถ้าไม่ตั้งรหัส"
                          className="w-full px-3 py-2 rounded-xl bg-black/35 border border-white/15 text-[13px] text-white focus:outline-none focus:border-white/35"
                        />
                      </div>

                      <div>
                        <label className="text-[11.5px] text-zinc-400 flex items-center gap-1.5 mb-1">
                          <Clock className="w-3.5 h-3.5" /> วันหมดอายุของลิงก์
                        </label>
                        <select
                          value={expiresHours}
                          onChange={(e) => setExpiresHours(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-[#0D0E12] border border-white/15 text-[13px] text-white focus:outline-none focus:border-white/35"
                        >
                          <option value="24">หมดอายุใน 24 ชั่วโมง</option>
                          <option value="168">หมดอายุใน 7 วัน</option>
                          <option value="720">หมดอายุใน 30 วัน</option>
                          <option value="never">ไม่มีกำหนด (ปิดเองได้ตลอด)</option>
                        </select>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={creating}
                      onClick={() => void handleCreateCloudLink()}
                      className="w-full py-2.5 px-4 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 font-semibold text-[13px] inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
                    >
                      {creating ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{createProgress || 'กำลังสร้างลิงก์...'}</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="w-4 h-4" />
                          <span>สร้างลิงก์แชร์ออนไลน์</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'manage' && (
            <div className="space-y-4">
              {!authUserId ? (
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-6 text-center space-y-3">
                  <p className="text-[13px] text-zinc-300">ล็อกอินด้วย Google เพื่อดูลิงก์แชร์และประวัติคนเปิดดูของคุณ</p>
                  <button
                    type="button"
                    onClick={onRequireLogin}
                    className="px-4 py-2 rounded-xl bg-white text-zinc-950 font-semibold text-[12.5px]"
                  >
                    ล็อกอินด้วย Google
                  </button>
                </div>
              ) : selectedShareForLogs ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedShareForLogs(null)}
                      className="text-[12.5px] text-zinc-300 hover:text-white underline underline-offset-2"
                    >
                      ← กลับไปรายการลิงก์ทั้งหมด
                    </button>
                    <button
                      type="button"
                      onClick={() => void openLogsForShare(selectedShareForLogs)}
                      className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-zinc-300"
                      title="รีเฟรชประวัติการเปิดดู"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h4 className="text-[14px] font-bold text-white">{selectedShareForLogs.title}</h4>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          selectedShareForLogs.is_active
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                            : 'bg-rose-500/15 text-rose-300 border border-rose-400/30'
                        }`}
                      >
                        {selectedShareForLogs.is_active ? 'เปิดใช้งานอยู่' : 'ปิดสิทธิ์แล้ว'}
                      </span>
                    </div>
                    <div className="text-[12px] text-zinc-400 flex flex-wrap gap-x-4 gap-y-1">
                      <span>ยอดเปิดดูทั้งหมด: <strong className="text-zinc-100">{selectedShareForLogs.view_count}</strong> ครั้ง</span>
                      <span>เปิดดูล่าสุด: {formatThaiDateTime(selectedShareForLogs.last_viewed_at)}</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[12.5px] font-semibold text-zinc-300">
                      ประวัติผู้เปิดดู ({viewLogs.length} รายการล่าสุด)
                    </div>
                    {loadingLogs ? (
                      <div className="py-8 flex justify-center text-zinc-400">
                        <Loader2 className="w-5 h-5 animate-spin" />
                      </div>
                    ) : viewLogs.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-white/15 p-6 text-center text-[12.5px] text-zinc-500">
                        ยังไม่มีคนอื่นเปิดดูลิงก์นี้
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {viewLogs.map((log) => {
                          const isBlocked = Boolean(
                            log.viewer_email &&
                              (selectedShareForLogs.blocked_emails || []).some(
                                (e) => e.toLowerCase() === log.viewer_email!.toLowerCase()
                              )
                          );
                          return (
                            <div
                              key={log.id}
                              className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3 flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {log.viewer_avatar ? (
                                  <img
                                    src={log.viewer_avatar}
                                    alt=""
                                    className="w-8 h-8 rounded-full object-cover border border-white/15 shrink-0"
                                  />
                                ) : (
                                  <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-[12px] font-bold text-zinc-300 shrink-0">
                                    {(log.viewer_name || 'G').slice(0, 1).toUpperCase()}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="text-[12.5px] font-semibold text-zinc-100 truncate">
                                    {log.viewer_name || 'ผู้เยี่ยมชมทั่วไป (ไม่ได้ล็อกอิน)'}
                                  </div>
                                  <div className="text-[11px] text-zinc-400 truncate">
                                    {log.viewer_email ? `${log.viewer_email} • ` : ''}
                                    {log.device_info || 'Unknown'} • {formatThaiDateTime(log.viewed_at)}
                                  </div>
                                </div>
                              </div>
                              {log.viewer_email && (
                                <button
                                  type="button"
                                  onClick={() => void handleToggleBlockEmail(selectedShareForLogs, log.viewer_email!)}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition-colors ${
                                    isBlocked
                                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30 hover:bg-emerald-500/25'
                                      : 'bg-rose-500/15 text-rose-300 border border-rose-400/30 hover:bg-rose-500/25'
                                  }`}
                                >
                                  {isBlocked ? 'ปลดบล็อก' : 'บล็อกคนนี้'}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold text-zinc-300">
                      ลิงก์แชร์ทั้งหมดของคุณ ({shares.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => void loadShares()}
                      className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/10 text-[11.5px] text-zinc-300 inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className={`w-3 h-3 ${loadingShares ? 'animate-spin' : ''}`} /> รีเฟรช
                    </button>
                  </div>

                  {loadingShares ? (
                    <div className="py-10 flex justify-center text-zinc-400">
                      <Loader2 className="w-5 h-5 animate-spin" />
                    </div>
                  ) : shares.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-[12.5px] text-zinc-500">
                      ยังไม่มีลิงก์แชร์ออนไลน์ กดปุ่ม &quot;แชร์&quot; ที่การ์ดหรือบอร์ดเพื่อสร้างลิงก์แรกได้เลย
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {shares.map((s) => {
                        const url = buildShareLinkUrl(s.token);
                        const expired = Boolean(s.expires_at && new Date(s.expires_at).getTime() < Date.now());
                        return (
                          <div
                            key={s.id}
                            className="rounded-2xl bg-white/[0.03] border border-white/[0.09] p-3.5 space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-[13.5px] font-semibold text-white truncate">{s.title}</span>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                                      !s.is_active
                                        ? 'bg-rose-500/15 text-rose-300 border border-rose-400/30'
                                        : expired
                                          ? 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                                    }`}
                                  >
                                    {!s.is_active ? 'ปิดสิทธิ์แล้ว' : expired ? 'หมดอายุ' : 'ใช้งานอยู่'}
                                  </span>
                                  {s.passcode_hash && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-white/10 text-[10px] text-zinc-300 inline-flex items-center gap-1">
                                      <Lock className="w-2.5 h-2.5" /> รหัสผ่าน
                                    </span>
                                  )}
                                  {s.require_login && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-cyan-500/15 text-[10px] text-cyan-300">
                                      บังคับล็อกอิน
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-zinc-400 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                                  <span>เปิดดู {s.view_count} ครั้ง</span>
                                  <span>สร้างเมื่อ {formatThaiDateTime(s.created_at)}</span>
                                  {s.expires_at && <span>หมดอายุ {formatThaiDateTime(s.expires_at)}</span>}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/[0.06]">
                              <button
                                type="button"
                                onClick={() => void copyText(url, s.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/15 text-[11.5px] text-zinc-200 inline-flex items-center gap-1"
                              >
                                {copiedId === s.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                {copiedId === s.id ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void openLogsForShare(s)}
                                className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/25 text-[11.5px] text-cyan-200 inline-flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" /> ดูคนเปิดดู ({s.view_count})
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleActive(s)}
                                className={`px-2.5 py-1.5 rounded-lg text-[11.5px] inline-flex items-center gap-1 border ${
                                  s.is_active
                                    ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/30 text-amber-200'
                                    : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/30 text-emerald-200'
                                }`}
                              >
                                {s.is_active ? <ShieldBan className="w-3 h-3" /> : <ShieldCheck className="w-3 h-3" />}
                                {s.is_active ? 'ปิดสิทธิ์' : 'เปิดสิทธิ์ใหม่'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteShare(s)}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 text-[11.5px] text-rose-300 inline-flex items-center gap-1 ml-auto"
                              >
                                <Trash2 className="w-3 h-3" /> ลบ
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
