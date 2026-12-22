import React, { useEffect, useState } from 'react';
import {
  X,
  Lock,
  ShieldBan,
  Clock,
  ExternalLink,
  Download,
  FileText,
  Image as ImageIcon,
  Video,
  Music,
  Link2,
  StickyNote,
  Loader2,
  LogIn,
  Eye,
  Maximize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  accessCloudShare,
  type AccessShareResponse,
} from '../services/cloudShareService';
import { MarkdownPreview } from './MarkdownPreview';

const SharedTextAttachmentPreview: React.FC<{
  url: string;
  name: string;
  isMarkdown: boolean;
}> = ({ url, name, isMarkdown }) => {
  const [text, setText] = useState<string | null>(null);
  const [mode, setMode] = useState<'preview' | 'raw'>('preview');

  useEffect(() => {
    let cancelled = false;
    fetch(url)
      .then((res) => (res.ok ? res.blob() : null))
      .then(async (blob) => {
        if (!blob || cancelled) return;
        const slice = blob.size > 200 * 1024 ? blob.slice(0, 200 * 1024) : blob;
        const content = await slice.text();
        if (!cancelled) setText(content);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (text === null) {
    return (
      <div className="rounded-xl bg-black/30 border border-white/10 p-3 text-[12px] text-zinc-400 inline-flex items-center gap-2">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        กำลังโหลดพรีวิว {name}...
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-black/35 border border-white/10 overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10 bg-white/[0.03]">
        <span className="text-[11.5px] text-zinc-300 font-medium truncate">
          {isMarkdown ? 'MD • ' : ''}
          {name}
        </span>
        {isMarkdown && (
          <div className="inline-flex items-center rounded-lg bg-white/[0.06] border border-white/10 p-0.5 text-[11px] shrink-0">
            <button
              type="button"
              onClick={() => setMode('preview')}
              className={`px-2 py-0.5 rounded-md ${
                mode === 'preview' ? 'bg-white text-zinc-950 font-semibold' : 'text-zinc-300'
              }`}
            >
              Preview
            </button>
            <button
              type="button"
              onClick={() => setMode('raw')}
              className={`px-2 py-0.5 rounded-md ${
                mode === 'raw' ? 'bg-white text-zinc-950 font-semibold' : 'text-zinc-300'
              }`}
            >
              Raw
            </button>
          </div>
        )}
      </div>
      <div className="max-h-96 overflow-auto p-3.5 allow-select">
        {isMarkdown && mode === 'preview' ? (
          <MarkdownPreview content={text} />
        ) : (
          <pre className="text-[12px] text-zinc-200 font-mono whitespace-pre-wrap break-words leading-relaxed">
            {text}
          </pre>
        )}
      </div>
    </div>
  );
};

interface SharedLinkViewerModalProps {
  token: string | null;
  authUserId?: string;
  onGoogleLogin: () => void;
  onClose: () => void;
}

interface LightboxMedia {
  kind: 'image' | 'video';
  src: string;
  poster?: string;
  title: string;
  allowDownload: boolean;
  fileName?: string;
}

export const SharedLinkViewerModal: React.FC<SharedLinkViewerModalProps> = ({
  token,
  authUserId,
  onGoogleLogin,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [resp, setResp] = useState<AccessShareResponse | null>(null);
  const [passcode, setPasscode] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [downloadingUrl, setDownloadingUrl] = useState<string | null>(null);

  const handleDirectDownload = async (url: string, fileName: string) => {
    setDownloadingUrl(url);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('download failed');
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fileName || 'pinora-file';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    } finally {
      setDownloadingUrl(null);
    }
  };

  // Fullscreen Zoom & Pan Lightbox state
  const [lightboxList, setLightboxList] = useState<LightboxMedia[]>([]);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const loadShare = async (pass?: string) => {
    if (!token) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await accessCloudShare(token, pass);
      setResp(data);
    } catch {
      setErrorMsg('ไม่สามารถโหลดลิงก์แชร์นี้ได้ในขณะนี้');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) {
      setResp(null);
      setPasscode('');
      setLightboxIdx(null);
      return;
    }
    void loadShare();
  }, [token, authUserId]);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [lightboxIdx]);

  if (!token) return null;

  const openLightbox = (list: LightboxMedia[], index: number) => {
    setLightboxList(list);
    setLightboxIdx(index);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const activeLightbox = lightboxIdx !== null ? lightboxList[lightboxIdx] || null : null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-[#07080A]/95 backdrop-blur-xl flex items-center justify-center p-3 sm:p-5 overscroll-none"
      role="dialog"
      aria-modal="true"
      aria-label="รายการที่แชร์จาก Pinora"
    >
      <div className="w-full max-w-4xl max-h-[92dvh] rounded-3xl bg-[#121318] border border-white/15 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
              Pinora Shared Link
            </div>
            <h2 className="text-[16px] font-bold text-white truncate">
              {resp && 'title' in resp && resp.title
                ? resp.title
                : resp?.status === 'ok'
                  ? resp.share.title
                  : 'กำลังเปิดลิงก์แชร์...'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/15 text-[12px] text-zinc-200 inline-flex items-center gap-1.5 shrink-0"
          >
            <X className="w-4 h-4" /> ปิด
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 overscroll-contain">
          {loading ? (
            <div className="py-16 flex flex-col items-center gap-3 text-zinc-400">
              <Loader2 className="w-7 h-7 animate-spin text-white" />
              <span className="text-[13px]">กำลังตรวจสอบสิทธิ์ลิงก์แชร์...</span>
            </div>
          ) : errorMsg ? (
            <div className="py-16 text-center text-[13.5px] text-rose-300">{errorMsg}</div>
          ) : !resp || resp.status === 'not_found' ? (
            <div className="py-16 text-center space-y-2">
              <ShieldBan className="w-10 h-10 text-zinc-500 mx-auto" />
              <p className="text-[15px] font-semibold text-white">ไม่พบลิงก์แชร์นี้</p>
              <p className="text-[12.5px] text-zinc-400">ลิงก์อาจถูกลบไปแล้วหรือพิมพ์ไม่ถูกต้อง</p>
            </div>
          ) : resp.status === 'revoked' ? (
            <div className="py-16 text-center space-y-2">
              <ShieldBan className="w-10 h-10 text-rose-400 mx-auto" />
              <p className="text-[15px] font-semibold text-white">ลิงก์นี้ถูกปิดสิทธิ์การเข้าถึงแล้ว</p>
              <p className="text-[12.5px] text-zinc-400">เจ้าของได้ยกเลิกการแชร์ลิงก์นี้แล้ว</p>
            </div>
          ) : resp.status === 'expired' ? (
            <div className="py-16 text-center space-y-2">
              <Clock className="w-10 h-10 text-amber-400 mx-auto" />
              <p className="text-[15px] font-semibold text-white">ลิงก์นี้หมดอายุแล้ว</p>
              <p className="text-[12.5px] text-zinc-400">กรุณาติดต่อเจ้าของเพื่อขอลิงก์แชร์ใหม่</p>
            </div>
          ) : resp.status === 'blocked' ? (
            <div className="py-16 text-center space-y-2">
              <ShieldBan className="w-10 h-10 text-rose-400 mx-auto" />
              <p className="text-[15px] font-semibold text-white">คุณไม่มีสิทธิ์เข้าถึงลิงก์นี้</p>
              <p className="text-[12.5px] text-zinc-400">บัญชีของคุณถูกถอนสิทธิ์จากเจ้าของลิงก์</p>
            </div>
          ) : resp.status === 'login_required' ? (
            <div className="py-14 max-w-sm mx-auto text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center mx-auto">
                <LogIn className="w-6 h-6 text-cyan-300" />
              </div>
              <div className="space-y-1">
                <h3 className="text-[15px] font-bold text-white">ต้องยืนยันตัวตนด้วย Google ก่อนดู</h3>
                <p className="text-[12.5px] text-zinc-400">
                  เจ้าของลิงก์ ({resp.owner_name || 'Pinora User'}) กำหนดให้ผู้เปิดดูต้องล็อกอินก่อนเข้าชม
                </p>
              </div>
              <button
                type="button"
                onClick={onGoogleLogin}
                className="w-full py-2.5 px-4 rounded-xl bg-white text-zinc-950 font-semibold text-[13px] hover:bg-zinc-200 transition-colors"
              >
                ล็อกอินด้วย Google เพื่อเปิดดู
              </button>
            </div>
          ) : resp.status === 'passcode_required' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadShare(passcode);
              }}
              className="py-12 max-w-sm mx-auto text-center space-y-4"
            >
              <div className="w-12 h-12 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6 text-white" />
              </div>
              <div className="space-y-1">
                <h3 className="text-[15px] font-bold text-white">ลิงก์นี้ป้องกันด้วยรหัสผ่าน</h3>
                <p className="text-[12.5px] text-zinc-400">กรอกรหัสผ่านที่ได้รับจากเจ้าของเพื่อเปิดดู</p>
              </div>
              <input
                type="password"
                autoFocus
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="กรอกรหัสผ่าน..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/20 text-center text-[14px] text-white focus:outline-none focus:border-white/50"
              />
              {resp.wrong_passcode && (
                <p className="text-[12px] text-rose-400">รหัสผ่านไม่ถูกต้อง กรุณาลองใหม่</p>
              )}
              <button
                type="submit"
                className="w-full py-2.5 px-4 rounded-xl bg-white text-zinc-950 font-semibold text-[13px] hover:bg-zinc-200 transition-colors"
              >
                ปลดล็อกเปิดดู
              </button>
            </form>
          ) : (() => {
            const items = resp.share.payload || [];
            const isSingle = items.length === 1;
            const allLightboxMedia: LightboxMedia[] = [];
            for (const it of items) {
              const hasMediaAtt = Boolean(
                it.attachments?.some((a) => a.mimeType.startsWith('image/') || a.mimeType.startsWith('video/'))
              );
              if (hasMediaAtt && it.attachments) {
                for (const att of it.attachments) {
                  if (att.mimeType.startsWith('image/')) {
                    allLightboxMedia.push({
                      kind: 'image',
                      src: att.publicUrl,
                      title: it.title,
                      allowDownload: resp.share.allow_download,
                      fileName: att.name,
                    });
                  } else if (att.mimeType.startsWith('video/')) {
                    allLightboxMedia.push({
                      kind: 'video',
                      src: att.publicUrl,
                      poster: it.thumbnail,
                      title: it.title,
                      allowDownload: resp.share.allow_download,
                      fileName: att.name,
                    });
                  }
                }
              } else if (it.thumbnail) {
                allLightboxMedia.push({
                  kind: 'image',
                  src: it.thumbnail,
                  title: it.title,
                  allowDownload: resp.share.allow_download,
                });
              }
            }

            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-zinc-400 pb-2 border-b border-white/[0.07]">
                  <span>
                    แชร์โดย: <strong className="text-zinc-200">{resp.share.owner_name || 'ผู้ใช้ Pinora'}</strong>
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-white/[0.07] text-zinc-200 inline-flex items-center gap-1">
                      <Eye className="w-3 h-3" />
                      {resp.share.allow_download ? 'ดูและดาวน์โหลดได้' : 'โหมดดูอย่างเดียว'}
                    </span>
                  </div>
                </div>

                <div
                  className={
                    isSingle
                      ? 'max-w-2xl mx-auto'
                      : 'grid grid-cols-1 sm:grid-cols-2 gap-3.5'
                  }
                >
                  {items.map((item) => {
                    const hasMediaAttachment = Boolean(
                      item.attachments?.some(
                        (a) => a.mimeType.startsWith('image/') || a.mimeType.startsWith('video/')
                      )
                    );
                    const findMediaIndex = (src: string) =>
                      Math.max(
                        0,
                        allLightboxMedia.findIndex((m) => m.src === src)
                      );

                    return (
                      <div
                        key={item.id}
                        className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2.5">
                          {/* Show thumbnail ONLY when there isn't already an embedded image/video attachment */}
                          {!hasMediaAttachment && item.thumbnail && (
                            <button
                              type="button"
                              onClick={() => openLightbox(allLightboxMedia, findMediaIndex(item.thumbnail!))}
                              className="group relative w-full rounded-xl overflow-hidden bg-black/40 block text-left"
                            >
                              <img
                                src={item.thumbnail}
                                alt={item.title}
                                className={`w-full object-cover ${isSingle ? 'max-h-[420px]' : 'aspect-video'}`}
                              />
                              <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded-full bg-black/75 text-white text-[11px] inline-flex items-center gap-1 opacity-85 group-hover:opacity-100">
                                <Maximize2 className="w-3 h-3" /> ขยาย / ซูม
                              </span>
                            </button>
                          )}

                          {item.attachments?.map((att, idx) =>
                            att.mimeType.startsWith('image/') ? (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => openLightbox(allLightboxMedia, findMediaIndex(att.publicUrl))}
                                className="group relative w-full rounded-xl overflow-hidden bg-black/40 block text-left"
                              >
                                <img
                                  src={att.publicUrl}
                                  alt={att.name}
                                  className={`w-full object-contain ${isSingle ? 'max-h-[460px]' : 'max-h-64'}`}
                                />
                                <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded-full bg-black/75 text-white text-[11px] inline-flex items-center gap-1 opacity-85 group-hover:opacity-100">
                                  <Maximize2 className="w-3 h-3" /> ขยาย / ซูม
                                </span>
                              </button>
                            ) : att.mimeType.startsWith('video/') ? (
                              <div key={idx} className="relative rounded-xl overflow-hidden bg-black">
                                <video
                                  src={att.publicUrl}
                                  poster={item.thumbnail}
                                  controls
                                  playsInline
                                  controlsList={resp.share.allow_download ? undefined : 'nodownload'}
                                  className={`w-full ${isSingle ? 'max-h-[460px]' : 'max-h-64'} bg-black`}
                                />
                              </div>
                            ) : att.mimeType.startsWith('audio/') ||
                              /\.(mp3|wav|m4a|ogg|aac|flac|opus|weba)$/i.test(att.name) ? (
                              <div
                                key={idx}
                                className="rounded-xl bg-black/40 border border-white/10 p-3 space-y-2"
                              >
                                <div className="flex items-center gap-2 text-[12px] text-sky-300 font-medium">
                                  <Music className="w-4 h-4 shrink-0" />
                                  <span className="truncate">{att.name}</span>
                                </div>
                                <audio
                                  src={att.publicUrl}
                                  controls
                                  controlsList={resp.share.allow_download ? undefined : 'nodownload'}
                                  className="w-full"
                                />
                              </div>
                            ) : att.mimeType === 'application/pdf' ||
                              att.name.toLowerCase().endsWith('.pdf') ? (
                              <div
                                key={idx}
                                className="rounded-xl bg-black/30 border border-white/10 p-3 flex items-center justify-between gap-2"
                              >
                                <div className="flex items-center gap-2 min-w-0 text-[12px] text-zinc-200">
                                  <FileText className="w-4 h-4 text-rose-300 shrink-0" />
                                  <span className="truncate">{att.name}</span>
                                </div>
                                <a
                                  href={att.publicUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="shrink-0 px-2.5 py-1 rounded-lg bg-white text-zinc-950 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-zinc-200"
                                >
                                  <ExternalLink className="w-3 h-3" /> เปิด PDF
                                </a>
                              </div>
                            ) : att.mimeType === 'text/markdown' ||
                              att.mimeType === 'text/plain' ||
                              /\.(md|markdown|txt|json|csv)$/i.test(att.name) ? (
                              <SharedTextAttachmentPreview
                                key={idx}
                                url={att.publicUrl}
                                name={att.name}
                                isMarkdown={
                                  att.mimeType === 'text/markdown' ||
                                  /\.(md|markdown)$/i.test(att.name)
                                }
                              />
                            ) : null
                          )}

                          <div className="flex items-center gap-1.5 text-[10.5px] text-zinc-400">
                            {item.type === 'image' && <ImageIcon className="w-3 h-3" />}
                            {item.type === 'video' && <Video className="w-3 h-3" />}
                            {item.type === 'audio' && <Music className="w-3 h-3" />}
                            {item.type === 'link' && <Link2 className="w-3 h-3" />}
                            {item.type === 'note' && <StickyNote className="w-3 h-3" />}
                            {item.type === 'file' && <FileText className="w-3 h-3" />}
                            <span>
                              {{
                                image: 'รูปภาพ',
                                video: 'วิดีโอ',
                                audio: 'เสียง',
                                link: 'ลิงก์',
                                note: 'โน้ต',
                                file: 'ไฟล์',
                              }[item.type]}
                            </span>
                          </div>

                          <h4 className="text-[14px] font-semibold text-white break-words">{item.title}</h4>
                          {item.content && (
                            <p className="text-[12.5px] text-zinc-300 whitespace-pre-wrap allow-select">
                              {item.content}
                            </p>
                          )}
                          {item.subtitle && !item.content && (
                            <p className="text-[12px] text-zinc-400">{item.subtitle}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.07]">
                          {allLightboxMedia.length > 0 &&
                            (item.attachments?.[0]?.publicUrl || item.thumbnail) && (
                              <button
                                type="button"
                                onClick={() =>
                                  openLightbox(
                                    allLightboxMedia,
                                    findMediaIndex(item.attachments?.[0]?.publicUrl || item.thumbnail!)
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11.5px] text-white inline-flex items-center gap-1.5"
                              >
                                <Maximize2 className="w-3.5 h-3.5" /> ขยายเต็มจอ
                              </button>
                            )}
                          {item.url && (
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/15 text-[11.5px] text-zinc-100 inline-flex items-center gap-1.5"
                            >
                              <ExternalLink className="w-3.5 h-3.5" /> เปิดลิงก์
                            </a>
                          )}
                          {resp.share.allow_download &&
                            item.attachments?.map((att, idx) => (
                              <button
                                key={idx}
                                type="button"
                                disabled={downloadingUrl === att.publicUrl}
                                onClick={() => void handleDirectDownload(att.publicUrl, att.name)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-[11.5px] text-emerald-200 inline-flex items-center gap-1.5 disabled:opacity-50"
                              >
                                {downloadingUrl === att.publicUrl ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Download className="w-3.5 h-3.5" />
                                )}
                                {downloadingUrl === att.publicUrl ? 'กำลังโหลด...' : 'ดาวน์โหลด'}
                              </button>
                            ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Fullscreen Zoom & Pan Lightbox */}
      {activeLightbox && (
        <div
          className="fixed inset-0 z-[130] bg-black/95 flex flex-col overscroll-none"
          onClick={() => setLightboxIdx(null)}
        >
          <div
            className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/10 bg-zinc-950/90 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-[13px] font-semibold text-white truncate">{activeLightbox.title}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {activeLightbox.kind === 'image' && (
                <>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.35).toFixed(2))))}
                    className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
                    title="ซูมออก"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <span className="text-[11.5px] text-zinc-300 tabular-nums w-12 text-center">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(5, Number((z + 0.35).toFixed(2))))}
                    className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
                    title="ซูมเข้า"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    }}
                    className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
                    title="รีเซ็ตขนาด"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setLightboxIdx(null)}
                className="p-2 rounded-lg bg-white/10 hover:bg-rose-500/30 text-white"
                title="ปิดเต็มจอ"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="flex-1 relative overflow-hidden flex items-center justify-center select-none"
            onClick={(e) => e.stopPropagation()}
            onWheel={(e) => {
              if (activeLightbox.kind !== 'image') return;
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.25 : -0.25;
              setZoom((z) => {
                const next = Math.min(5, Math.max(0.5, Number((z + delta).toFixed(2))));
                if (next <= 1) setPan({ x: 0, y: 0 });
                return next;
              });
            }}
            onPointerDown={(e) => {
              if (activeLightbox.kind !== 'image' || zoom <= 1) return;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              setDragging({ startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y });
            }}
            onPointerMove={(e) => {
              if (!dragging) return;
              setPan({
                x: dragging.origX + (e.clientX - dragging.startX),
                y: dragging.origY + (e.clientY - dragging.startY),
              });
            }}
            onPointerUp={() => setDragging(null)}
            onPointerCancel={() => setDragging(null)}
          >
            {activeLightbox.kind === 'image' ? (
              <img
                src={activeLightbox.src}
                alt={activeLightbox.title}
                draggable={false}
                style={{
                  transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                  transition: dragging ? 'none' : 'transform 120ms ease-out',
                  cursor: zoom > 1 ? (dragging ? 'grabbing' : 'grab') : 'zoom-in',
                }}
                onDoubleClick={() => {
                  if (zoom > 1) {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  } else {
                    setZoom(2.2);
                  }
                }}
                className="max-w-[94vw] max-h-[84vh] object-contain"
              />
            ) : (
              <video
                src={activeLightbox.src}
                poster={activeLightbox.poster}
                controls
                autoPlay
                playsInline
                controlsList={activeLightbox.allowDownload ? undefined : 'nodownload'}
                className="max-w-[94vw] max-h-[84vh] rounded-xl bg-black"
              />
            )}

            {lightboxList.length > 1 && lightboxIdx !== null && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setLightboxIdx((lightboxIdx - 1 + lightboxList.length) % lightboxList.length)
                  }
                  className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/70 hover:bg-white/20 text-white border border-white/15"
                  aria-label="ก่อนหน้า"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxIdx((lightboxIdx + 1) % lightboxList.length)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/70 hover:bg-white/20 text-white border border-white/15"
                  aria-label="ถัดไป"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
