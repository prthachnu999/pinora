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
  Link2,
  StickyNote,
  Loader2,
  LogIn,
  Eye,
} from 'lucide-react';
import {
  accessCloudShare,
  type AccessShareResponse,
} from '../services/cloudShareService';

interface SharedLinkViewerModalProps {
  token: string | null;
  authUserId?: string;
  onGoogleLogin: () => void;
  onClose: () => void;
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
      return;
    }
    void loadShare();
  }, [token, authUserId]);

  if (!token) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-[#07080A]/95 backdrop-blur-xl flex items-center justify-center p-3 sm:p-5 overscroll-none"
      role="dialog"
      aria-modal="true"
      aria-label="รายการที่แชร์จาก Pinora"
    >
      <div className="w-full max-w-3xl max-h-[92dvh] rounded-3xl bg-[#121318] border border-white/15 shadow-2xl flex flex-col overflow-hidden">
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
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-zinc-400 pb-2 border-b border-white/[0.07]">
                <span>แชร์โดย: <strong className="text-zinc-200">{resp.share.owner_name || 'ผู้ใช้ Pinora'}</strong></span>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-white/[0.07] text-zinc-200 inline-flex items-center gap-1">
                    <Eye className="w-3 h-3" />
                    {resp.share.allow_download ? 'ดูและดาวน์โหลดได้' : 'โหมดดูอย่างเดียว'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {(resp.share.payload || []).map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-white/[0.03] border border-white/10 p-3.5 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      {item.thumbnail && (
                        <img
                          src={item.thumbnail}
                          alt={item.title}
                          className="w-full aspect-video object-cover rounded-xl bg-black/40"
                        />
                      )}
                      {item.attachments?.map((att, idx) =>
                        att.mimeType.startsWith('image/') ? (
                          <img
                            key={idx}
                            src={att.publicUrl}
                            alt={att.name}
                            className="w-full max-h-60 object-contain rounded-xl bg-black/40"
                          />
                        ) : att.mimeType.startsWith('video/') ? (
                          <video
                            key={idx}
                            src={att.publicUrl}
                            controls
                            controlsList={resp.share.allow_download ? undefined : 'nodownload'}
                            className="w-full max-h-60 rounded-xl bg-black"
                          />
                        ) : null
                      )}

                      <div className="flex items-center gap-1.5 text-[10.5px] text-zinc-400">
                        {item.type === 'image' && <ImageIcon className="w-3 h-3" />}
                        {item.type === 'video' && <Video className="w-3 h-3" />}
                        {item.type === 'link' && <Link2 className="w-3 h-3" />}
                        {item.type === 'note' && <StickyNote className="w-3 h-3" />}
                        {item.type === 'file' && <FileText className="w-3 h-3" />}
                        <span>{{ image: 'รูปภาพ', video: 'วิดีโอ', link: 'ลิงก์', note: 'โน้ต', file: 'ไฟล์' }[item.type]}</span>
                      </div>

                      <h4 className="text-[13.5px] font-semibold text-white break-words">{item.title}</h4>
                      {item.content && (
                        <p className="text-[12px] text-zinc-300 whitespace-pre-wrap allow-select">{item.content}</p>
                      )}
                      {item.subtitle && !item.content && (
                        <p className="text-[12px] text-zinc-400">{item.subtitle}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.07]">
                      {item.url && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11.5px] text-white inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" /> เปิดลิงก์
                        </a>
                      )}
                      {resp.share.allow_download &&
                        item.attachments?.map((att, idx) => (
                          <a
                            key={idx}
                            href={att.publicUrl}
                            download={att.name}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-[11.5px] text-emerald-200 inline-flex items-center gap-1"
                          >
                            <Download className="w-3 h-3" /> ดาวน์โหลด {att.name.slice(0, 18)}
                          </a>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
