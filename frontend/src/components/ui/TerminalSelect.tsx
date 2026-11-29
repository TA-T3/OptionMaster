import React, { useEffect, useMemo, useRef, useState } from "react";
import { CheckIcon, ChevronDownIcon, SearchIcon, XIcon } from "./Icons";

export interface TerminalSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
}

interface TerminalSelectProps {
  value: string;
  options: TerminalSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  menuWidthClass?: string;
}

export const TerminalSelect: React.FC<TerminalSelectProps> = ({
  value,
  options,
  onChange,
  placeholder = "انتخاب...",
  searchable = false,
  searchPlaceholder = "جستجو...",
  disabled = false,
  ariaLabel,
  className = "",
  menuWidthClass = "min-w-[220px]",
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(q)) ||
        (o.badge && o.badge.toLowerCase().includes(q))
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      const idx = filteredOptions.findIndex((o) => o.value === value);
      setActiveIdx(idx >= 0 ? idx : 0);
      if (searchable) {
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
      }
    } else {
      setQuery("");
    }
  }, [open, searchable, value, filteredOptions.length]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((prev) => Math.min(filteredOptions.length - 1, prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((prev) => Math.max(0, prev - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filteredOptions[activeIdx];
      if (target) {
        onChange(target.value);
        setOpen(false);
      }
    }
  };

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`} onKeyDown={handleKeyDown}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        className="w-full h-10 md:h-7 px-2.5 bg-[#141C2E] hover:bg-[#1A243B] border border-[#1E293B] hover:border-[#283548] rounded-md text-[11.5px] text-[#F8FAFC] flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D294]"
      >
        <span className="truncate flex items-center gap-1.5">
          <span className="font-medium">{selectedOption ? selectedOption.label : placeholder}</span>
          {selectedOption?.sublabel && (
            <span className="text-[#90A1B9] text-[11px] t-num">{selectedOption.sublabel}</span>
          )}
        </span>
        <ChevronDownIcon
          className={`w-3.5 h-3.5 text-[#90A1B9] shrink-0 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute right-0 mt-1 z-50 ${menuWidthClass} w-full bg-[#111726] border border-[#283548] rounded-lg shadow-xl overflow-hidden`}
        >
          {searchable && (
            <div className="p-1.5 border-b border-[#1E293B] bg-[#0E1422]">
              <div className="relative flex items-center">
                <SearchIcon className="w-3.5 h-3.5 text-[#90A1B9] absolute right-2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIdx(0);
                  }}
                  placeholder={searchPlaceholder}
                  className="w-full h-7 pr-7 pl-6 bg-[#080C17] border border-[#1E293B] focus:border-[#00D294] rounded-md text-[11.5px] text-[#F8FAFC] placeholder-[#64748B] focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="پاک کردن جستجو"
                    onClick={() => setQuery("")}
                    className="absolute left-1.5 text-[#90A1B9] hover:text-[#F8FAFC] cursor-pointer"
                  >
                    <XIcon className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="max-h-64 overflow-y-auto py-1">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-3 text-[11px] text-[#64748B] text-center">موردی یافت نشد</div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isActive = idx === activeIdx;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full px-2.5 py-2.5 md:py-1.5 text-right text-[11.5px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-[#00D294]/[0.14] text-[#34F5B5]"
                        : isActive
                        ? "bg-[#141C2E] text-[#F8FAFC]"
                        : "text-[#CBD5E1] hover:bg-[#141C2E]"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span className="font-medium truncate">{opt.label}</span>
                      {opt.sublabel && (
                        <span className="text-[11px] text-[#90A1B9] t-num">{opt.sublabel}</span>
                      )}
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {opt.badge && (
                        <span className="text-[10.5px] text-[#90A1B9] bg-[#080C17] border border-[#1E293B] px-1.5 py-0.5 rounded-md t-num">
                          {opt.badge}
                        </span>
                      )}
                      {isSelected && <CheckIcon className="w-3.5 h-3.5 text-[#00D294]" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
