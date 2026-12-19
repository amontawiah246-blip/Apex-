import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface OptionSelectProps<T extends string | number> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}

/** A drop-down whose choices slide up from the bottom of the screen. */
export function OptionSelect<T extends string | number>({
  label,
  value,
  options,
  onChange,
  className = 'min-w-[148px]',
}: OptionSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);

  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={`flex h-9 items-center justify-between gap-3 rounded-xl border px-3 text-[14px] ${
          open ? 'border-accent' : 'border-line'
        } ${className}`}
      >
        <span className="truncate">{current?.label ?? value}</span>
        {open ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
      </button>
      {open &&
        createPortal(
          <div
            className="ui-scrim fixed inset-0 z-[110] flex items-end justify-center"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          >
            <div
              role="listbox"
              aria-label={label}
              className="sheet-up max-h-[70dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-[15px] text-ink shadow-float"
            >
              {options.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={option.value === value}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className={`block w-full rounded-lg px-4 py-3 text-left ${
                    option.value === value
                      ? 'bg-accent font-semibold text-white'
                      : 'active:bg-fill'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
