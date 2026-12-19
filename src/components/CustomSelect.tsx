import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface CustomSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  accent?: boolean;
}

interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: CustomSelectOption[];
  placeholder?: string;
  className?: string;
}

export function CustomSelect({
  value,
  onChange,
  options,
  placeholder = 'เลือกตัวเลือก...',
  className = '',
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((o) => o.value === value) || options[0];

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey, true);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={`relative ${open ? 'z-[90]' : ''} ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`w-full px-3.5 py-2.5 rounded-2xl bg-zinc-950/90 border text-left text-[13px] flex items-center justify-between gap-2 transition-all ${
          open
            ? 'border-white/40 ring-2 ring-white/15 text-white'
            : 'border-white/15 hover:border-white/30 text-zinc-100'
        }`}
      >
        <span className="truncate font-medium">{selected?.label || placeholder}</span>
        <ChevronDown
          className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180 text-white' : ''
          }`}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 z-[95] rounded-2xl bg-[#14161D] border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.85)] p-1.5 max-h-60 overflow-y-auto">
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <React.Fragment key={opt.value}>
                {opt.accent && options.length > 1 && (
                  <div className="my-1 border-t border-white/[0.08]" />
                )}
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full px-3 py-2.5 rounded-xl text-left text-[13px] flex items-center justify-between gap-2 transition-colors ${
                    isSelected
                      ? 'bg-white/15 text-white font-semibold'
                      : opt.accent
                      ? 'text-zinc-200 hover:bg-white/[0.1] font-medium'
                      : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="block truncate">{opt.label}</span>
                    {opt.sublabel && (
                      <span className="block text-[11px] text-zinc-400 truncate mt-0.5">
                        {opt.sublabel}
                      </span>
                    )}
                  </div>
                  {isSelected && <Check className="w-4 h-4 text-white shrink-0" />}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
