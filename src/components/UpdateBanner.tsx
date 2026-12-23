import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';

export function UpdateBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onSwUpdate = () => setVisible(true);
    window.addEventListener('pinora:sw-update', onSwUpdate);
    return () => {
      window.removeEventListener('pinora:sw-update', onSwUpdate);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 sm:bottom-5 left-1/2 -translate-x-1/2 z-[95] w-[calc(100vw-2rem)] max-w-sm px-3.5 py-2.5 rounded-2xl bg-[#121318]/95 border border-sky-400/35 shadow-[0_12px_36px_rgba(0,0,0,0.55)] backdrop-blur-md flex items-center justify-between gap-2.5"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-7 h-7 rounded-xl bg-sky-500/20 text-sky-300 flex items-center justify-center shrink-0">
          <RefreshCw className="w-3.5 h-3.5" />
        </span>
        <p className="text-[12.5px] font-medium text-zinc-100 truncate">
          มีเวอร์ชันใหม่ของ Pinora
        </p>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-3 py-1.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-[12px] font-semibold transition-colors"
        >
          อัปเดตเลย
        </button>
        <button
          type="button"
          aria-label="ปิดการแจ้งเตือนอัปเดต"
          onClick={() => setVisible(false)}
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
