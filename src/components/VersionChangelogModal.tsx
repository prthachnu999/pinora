import React from 'react';
import { X, Sparkles, ShieldCheck, Layers, Cloud, Lock, Send } from 'lucide-react';

export const PINORA_VERSION = 'v2.6.2';
export const PINORA_RELEASE_DATE = '22 ธ.ค. 2026';

interface ChangelogEntry {
  version: string;
  date: string;
  badge?: string;
  title: string;
  items: string[];
}

const PINORA_CAPABILITIES = [
  {
    icon: Layers,
    title: 'จัดเก็บบอร์ดและสื่อครบจบในที่เดียว',
    desc: 'เก็บลิงก์ รูปภาพ วิดีโอ เสียง ไฟล์เอกสาร/Markdown และโน้ต แบ่งหมวดหมู่ย่อยในบอร์ดพร้อมกรองแท็กและค้นหาด่วน (Ctrl+K)',
  },
  {
    icon: Cloud,
    title: 'ซิงค์ข้ามอุปกรณ์ผ่าน Google Drive & Cloud',
    desc: 'อัปโหลดไฟล์ใหญ่และอัลบั้มขึ้น Google Drive แยกโฟลเดอร์ตามบอร์ดอัตโนมัติ เปิดดูได้ทั้งคอมและมือถือ',
  },
  {
    icon: Lock,
    title: 'ห้องลับ Private Vault เข้ารหัส AES-256-GCM',
    desc: 'ล็อกบอร์ดและไฟล์ส่วนตัวด้วยรหัสผ่าน + Recovery Key เข้ารหัสฝั่งเครื่องก่อนซิงค์ขึ้นคลาวด์',
  },
  {
    icon: Send,
    title: 'เชื่อมต่อ Studio OS แบบสองทาง',
    desc: 'ส่งไฟล์หรือลิงก์จาก Pinora เข้า My-Personal-Space เพื่อแปลง/อัปสเกล/ดาวน์โหลด แล้วบันทึกกลับอัลบั้มเดิมทันที',
  },
];

const PINORA_CHANGELOG: ChangelogEntry[] = [
  {
    version: 'v2.6.2',
    date: '22 ธ.ค. 2026',
    badge: 'ล่าสุด',
    title: 'Pinora AI ถาม-ตอบต่อเนื่อง (Multi-turn Chat) & รองรับ YouTube / คลิปโซเชียลครบ',
    items: [
      'อัปเกรดหน้าต่าง Pinora AI ให้ถาม-ตอบต่อเนื่องแบบแชทได้ไม่จำกัดรอบ (จำบริบทคำตอบก่อนหน้าและใช้ไฟล์ที่อัปโหลดไว้แล้วซ้ำโดยไม่ต้องส่งไฟล์ใหญ่ใหม่)',
      'เพิ่มปุ่ม AI ให้ครบทุกประเภท: คลิป YouTube (วิเคราะห์ตรงจากลิงก์ไม่ต้องโหลด), คลิปโซเชียล/อัลบั้ม (Facebook/TikTok/IG), ไฟล์เสียง (พร้อมปุ่มลัดข้าง Clear Voice), PDF, รูป, .md, โน้ต และลิงก์เว็บ',
      'ปรับปุ่มทดสอบคีย์ให้เร็วใน < 1 วินาทีพร้อมดึงรายชื่อโมเดลจริง และเพิ่มระบบ Auto-Fallback + ปุ่ม "ลองใหม่" เมื่อเซิร์ฟเวอร์ Gemini หนาแน่นชั่วคราว (503)',
    ],
  },
  {
    version: 'v2.6.1',
    date: '22 ธ.ค. 2026',
    title: 'อัปเดตโมเดล Gemini ล่าสุด (ดึงรุ่นจริงจาก API Key) & ปรับ Sidebar ให้โล่งขึ้น',
    items: [
      'อัปเดตรายชื่อโมเดลเริ่มต้นเป็นรุ่นล่าสุดที่ยังใช้งานได้จริง (Gemini 3.8 Flash, Gemini 3.5 Flash-Lite, Gemini 3.1 Pro Preview) แทนรุ่น 2.0/2.5 ที่ปลดระวางแล้ว',
      'เพิ่มปุ่ม "ดึงรุ่นจริงจากคีย์" เพื่อดึงรายชื่อโมเดลที่ API Key ของคุณเรียกใช้ได้จริงแบบสดๆ พร้อมช่องพิมพ์รหัสโมเดลเอง',
      'ยุบปุ่มด้านล่าง Sidebar (เวอร์ชัน / แชร์ / AI) ให้เหลือแถบเดียวกะทัดรัด และย้ายเมนูตั้งค่าเต็มไปไว้ในเมนูโปรไฟล์มุมขวาบน เพื่อให้แถบตัวกรองด่วนใน Sidebar โล่งไม่อึดอัด',
    ],
  },
  {
    version: 'v2.6.0',
    date: '22 ธ.ค. 2026',
    title: 'Pinora AI (BYOK Gemini): ถอดเสียง สรุปประชุม OCR และสรุปไฟล์เป็น .md',
    items: [
      'เพิ่มระบบ Pinora AI แบบ BYOK (ใส่ Gemini API Key ของคุณเอง เก็บเฉพาะในเบราว์เซอร์เครื่องนี้ ไม่ส่งขึ้นฐานข้อมูลกลาง)',
      'รองรับครบทุกสื่อ: ถอดเสียง/สรุปการประชุมจากไฟล์เสียง (รองรับไฟล์ใหญ่ 85 MB+ ผ่าน Gemini Files API), สรุปคลิปวิดีโอ, อ่านข้อความ OCR จากรูป/PDF, และสรุป/จัดระเบียบ/แปลงเป็น Checklist จากไฟล์ .md และโน้ต',
      'กด "บันทึกเป็นไฟล์ .md ลงบอร์ด" ได้ทันทีจากผลลัพธ์ AI พร้อมซิงค์ขึ้น Google Drive และจัดเข้าหมวดย่อยเดียวกับไฟล์ต้นฉบับอัตโนมัติ',
      'รองรับเลือกรุ่นโมเดล (Gemini 2.5 Flash / 2.5 Pro / 2.0 Flash) และปุ่มทดสอบการเชื่อมต่อ API Key ในหน้าตั้งค่า',
    ],
  },
  {
    version: 'v2.5.1',
    date: '22 ธ.ค. 2026',
    title: 'อัปเกรดตัวเล่นเสียงเป็น Scrolling Timeline Waveform + ปักธง & Clear Voice',
    items: [
      'เปลี่ยนตัวเล่นเสียงเป็นสไตล์ Voice Recorder Pro: ตัวเลขเวลาใหญ่ระดับเสี้ยววินาที, ไม้บรรทัดเวลา, เส้น Playhead สีแดงตรงกลาง และลากคลื่นซ้าย-ขวาเพื่อกรอละเอียดได้',
      'เพิ่มแถบ Seekbar เต็มความยาวทั้งไฟล์ด้านล่างสำหรับข้ามนาทีไกลๆ ในไฟล์ประชุมยาว พร้อมแสดงจุดธงที่ปักไว้',
      'เพิ่มระบบปักธง (Bookmarks 🚩 / คีย์ลัด M) บันทึกจุดสำคัญติดกับไฟล์เสียงถาวรและกดกระโดดกลับไปฟังได้ทันที',
      'เพิ่มโหมด Clear Voice (Web Audio API) ตัดเสียงหึ่งความถี่ต่ำและดันเสียงพูดให้ชัดขึ้นแบบ Real-time ฟรีในเบราว์เซอร์',
      'เพิ่มแคชคลื่นเสียงจริงใน IndexedDB และปุ่ม "สร้างคลื่นจริง" สำหรับไฟล์ขนาดใหญ่ (> 25 MB)',
    ],
  },
  {
    version: 'v2.5.0',
    date: '22 ธ.ค. 2026',
    title: 'ตัวเล่นเสียงคลื่นเสียง, พรีวิว Markdown, อัปโหลดเบื้องหลัง & หมวดหมู่ย่อยในบอร์ด',
    items: [
      'เพิ่มระบบอัปโหลดแบบเบื้องหลัง (Background) + อัปโหลดขนาน 2 ไฟล์พร้อมกัน และแบ่ง Chunk 8 MB พร้อมต่ออัตโนมัติเมื่อเน็ตกระตุก ไม่บล็อกหน้าต่างระหว่างรอซิงค์ Google Drive',
      'เพิ่มตัวเล่นไฟล์เสียงพร้อมคลื่นเสียง (Hybrid Waveform) กรอ ±15 วิ ปรับความเร็ว 0.75x–2x คีย์ลัด Space/ลูกศร และรองรับไฟล์เสียงเดิมที่เคยบันทึกไว้ทันที',
      'เพิ่มโหมดพรีวิวไฟล์ Markdown (.md/.markdown) พร้อมปุ่มสลับ Preview | Raw รองรับหัวข้อ ตัวหนา รายการ Checkbox ตาราง บล็อกโค้ด และพรีวิวไฟล์ข้อความ (.txt/.json/.csv) รวมถึงในหน้าลิงก์แชร์',
      'ปรับปรุงพรีวิว PDF เพิ่มปุ่มเปิดแท็บใหม่สำหรับมือถือ และรองรับเล่นไฟล์เสียง/เปิด PDF ในหน้าลิงก์แชร์ออนไลน์',
      'เพิ่มระบบหมวดหมู่ย่อย (โฟลเดอร์ย่อย 1 ชั้น) และแถบกรองตามแท็กในบอร์ด พร้อมซิงค์สร้างโฟลเดอร์ย่อยใน Google Drive อัตโนมัติ และเพิ่มตัวกรองประเภท "เสียง"',
    ],
  },
  {
    version: 'v2.4.0',
    date: '21 ธ.ค. 2026',
    title: 'อัปเกรดมือถือ, แก้ปุ่มส่งเข้า Studio OS & เพิ่มระบบป้องกันเว็บ',
    items: [
      'ปรับ UI กล่องสถิติหน้าแรกบนมือถือ (2×2) ให้เป็นระเบียบ ลบเส้นขอบโค้งที่เพี้ยนออก',
      'แก้บัคปุ่ม "ส่งต่อ" บนลิงก์วิดีโอ (เช่น YouTube) ให้ส่งเข้า Studio OS Downloader ได้จริง ไม่ขึ้นไม่พบไฟล์',
      'เปลี่ยนชื่อปุ่มให้ชัดเจน ("ส่งเข้า Studio OS" สำหรับไฟล์ และ "โหลดผ่าน Studio OS" สำหรับลิงก์) และซ่อนปุ่มที่ไม่เกี่ยวข้องในโน้ตข้อความ',
      'แก้ปัญหามือถือปัดลงในหน้าต่าง Studio OS แล้วไปรีเฟรชเว็บ พร้อมเพิ่มท่าปัดลงเพื่อปิดหน้าต่างได้จริง',
      'เพิ่มระบบป้องกันการก็อปเว็บ/คลิกขวา/ดูดข้อมูล และบล็อก AI Bot Crawlers (robots.txt + meta noai)',
      'เพิ่มระบบแชร์ครบวงจร: แชร์ส่งตรงเข้าแอปอื่น (Web Share API) + สร้างลิงก์แชร์ออนไลน์ที่ตั้งรหัสผ่าน วันหมดอายุ โหมดดูอย่างเดียว ปิดสิทธิ์ย้อนหลัง ดูประวัติคนเปิดดู และบล็อกรายคนได้',
      'เพิ่มหน้าต่างรายละเอียดเวอร์ชั่นและความสามารถของเว็บพร้อมประวัติการอัปเดต',
    ],
  },
  {
    version: 'v2.3.0',
    date: '20 ธ.ค. 2026',
    title: 'Private Vault เข้ารหัส AES-256-GCM & Recovery Key',
    items: [
      'เพิ่มระบบเข้ารหัสข้อมูลห้องลับฝั่งเครื่อง (Client-Side AES-256-GCM) พร้อมชุด Recovery Key สำหรับกู้คืน',
      'ป้องกันข้อมูลเข้ารหัสทับกันเมื่อเปิดหลายแท็บหรือซิงค์ข้ามอุปกรณ์',
      'จัดอัลบั้มหลายไฟล์ลงโฟลเดอร์ย่อยใน Google Drive อัตโนมัติเมื่อซิงค์หรือย้ายบอร์ด',
    ],
  },
  {
    version: 'v2.2.0',
    date: '20 ธ.ค. 2026',
    title: 'เชื่อมต่อ My-Personal-Space (Studio OS) แบบป๊อปอัปในแอป',
    items: [
      'เปิด Studio OS เป็นหน้าต่างป๊อปอัป (Bottom Sheet บนมือถือ) และบันทึกงานกลับเข้า Pinora ต่อเนื่องได้หลายรอบโดยไม่ทับไฟล์เดิม',
      'รองรับการส่งไฟล์และลิงก์ข้ามแอปสองทางแบบตรงจุด ไม่แย่งแท็บเบื้องหลัง',
    ],
  },
  {
    version: 'v2.1.0',
    date: '20 ธ.ค. 2026',
    title: 'โหมดแบ่งจอหลายบอร์ด & ลากจัดระเบียบด้วย Pointer Events',
    items: [
      'รองรับโหมดแบ่งจอ (2–4 ช่อง) และหน้าต่างลอย (Floating Windows) สำหรับลากย้ายรายการข้ามบอร์ด',
      'เปลี่ยนระบบลากบอร์ดเป็น Pointer Events เพื่อให้เลื่อนล้อเมาส์และทัชบนมือถือได้ลื่นขึ้น',
    ],
  },
];

interface VersionChangelogModalProps {
  open: boolean;
  onClose: () => void;
}

export const VersionChangelogModal: React.FC<VersionChangelogModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/65 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overscroll-none"
      role="dialog"
      aria-modal="true"
      aria-label="รายละเอียดเวอร์ชั่น Pinora"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88dvh] rounded-3xl bg-[#121318] border border-white/15 shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-[16px] font-bold text-white">Pinora</h3>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 border border-emerald-400/30 text-emerald-300">
                  {PINORA_VERSION}
                </span>
                <span className="text-[11px] text-zinc-400">อัปเดต {PINORA_RELEASE_DATE}</span>
              </div>
              <p className="text-[12px] text-zinc-400 truncate">
                เก็บไว้ ค้นหาง่าย ไม่หล่นหาย — เว็บแอปอัปเดตอัตโนมัติ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างเวอร์ชั่น"
            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6 overscroll-contain">
          {/* Capabilities */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-zinc-200">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Pinora ทำอะไรได้บ้าง?</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {PINORA_CAPABILITIES.map((cap) => {
                const Icon = cap.icon;
                return (
                  <div
                    key={cap.title}
                    className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-3.5 space-y-1"
                  >
                    <div className="flex items-center gap-2 text-[12.5px] font-semibold text-zinc-100">
                      <Icon className="w-4 h-4 text-zinc-300 shrink-0" />
                      <span>{cap.title}</span>
                    </div>
                    <p className="text-[11.5px] text-zinc-400 leading-relaxed">{cap.desc}</p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Changelog */}
          <section className="space-y-3">
            <div className="text-[13px] font-semibold text-zinc-200">
              ประวัติการอัปเดต (Changelog)
            </div>
            <div className="space-y-3">
              {PINORA_CHANGELOG.map((entry) => (
                <div
                  key={entry.version}
                  className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-lg bg-white/10 text-white text-[11.5px] font-bold">
                        {entry.version}
                      </span>
                      {entry.badge && (
                        <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 text-[10.5px] font-semibold">
                          {entry.badge}
                        </span>
                      )}
                      <span className="text-[13px] font-semibold text-zinc-100">{entry.title}</span>
                    </div>
                    <span className="text-[11px] text-zinc-500">{entry.date}</span>
                  </div>
                  <ul className="space-y-1.5 pl-4 list-disc text-[12px] text-zinc-300 leading-relaxed">
                    {entry.items.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="px-5 py-3.5 border-t border-white/10 flex items-center justify-between gap-3 text-[11.5px] text-zinc-400 shrink-0">
          <span>เว็บแอปอัปเดตอัตโนมัติเมื่อรีเฟรชหน้าเว็บ (ไม่ต้องติดตั้งใหม่)</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-white text-zinc-950 font-semibold text-[12px] hover:bg-zinc-200 transition-colors"
          >
            ปิด
          </button>
        </div>
      </div>
    </div>
  );
};
