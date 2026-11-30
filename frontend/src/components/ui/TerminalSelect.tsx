import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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

type Placement = "bottom" | "top";

interface MenuCoords {
  placement: Placement;
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxWidth: number;
  maxHeight: number;
}

const MENU_ESTIMATED_HEIGHT = 240;
const VIEWPORT_PAD = 10;
const GAP = 4;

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
  const [placement, setPlacement] = useState<Placement>("bottom");
  const [menuCoords, setMenuCoords] = useState<MenuCoords | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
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

  const computePlacementAndCoords = useCallback((): MenuCoords | null => {
    const triggerEl = triggerRef.current;
    if (!triggerEl || typeof window === "undefined") return null;

    const rect = triggerEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const spaceBelow = vh - rect.bottom - VIEWPORT_PAD;
    const spaceAbove = rect.top - VIEWPORT_PAD;

    const nextPlacement: Placement =
      spaceBelow >= MENU_ESTIMATED_HEIGHT || spaceBelow >= spaceAbove ? "bottom" : "top";

    const maxWidth = Math.max(160, vw - VIEWPORT_PAD * 2);
    const minWidth = Math.min(maxWidth, rect.width);
    const measuredWidth = menuRef.current?.offsetWidth ?? Math.max(minWidth, searchable ? 240 : 180);
    const clampedWidth = Math.min(maxWidth, Math.max(minWidth, measuredWidth));

    // Align right edge to trigger in RTL while clamping strictly within viewport
    const idealLeft = rect.right - clampedWidth;
    const maxLeft = Math.max(VIEWPORT_PAD, vw - clampedWidth - VIEWPORT_PAD);
    const left = Math.max(VIEWPORT_PAD, Math.min(idealLeft, maxLeft));

    const availableSpace = nextPlacement === "bottom" ? spaceBelow : spaceAbove;
    const listAllowance = searchable ? 44 : 8;
    const maxHeight = Math.max(120, Math.min(256, availableSpace - GAP - listAllowance));

    setPlacement(nextPlacement);
    if (nextPlacement === "bottom") {
      return {
        placement: "bottom",
        top: rect.bottom + GAP,
        left,
        minWidth,
        maxWidth,
        maxHeight,
      };
    }
    return {
      placement: "top",
      bottom: vh - rect.top + GAP,
      left,
      minWidth,
      maxWidth,
      maxHeight,
    };
  }, [searchable]);

  // Keep closed-state arrow direction synced with actual viewport position
  useEffect(() => {
    const syncPlacement = () => {
      computePlacementAndCoords();
    };
    syncPlacement();
    window.addEventListener("resize", syncPlacement);
    window.addEventListener("scroll", syncPlacement, true);
    return () => {
      window.removeEventListener("resize", syncPlacement);
      window.removeEventListener("scroll", syncPlacement, true);
    };
  }, [computePlacementAndCoords]);

  useLayoutEffect(() => {
    if (!open) {
      setMenuCoords(null);
      return;
    }
    const update = () => {
      const next = computePlacementAndCoords();
      if (next) setMenuCoords(next);
    };
    update();
    const raf = window.requestAnimationFrame(update);
    window.addEventListener("resize", update);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", update);
    };
  }, [open, filteredOptions.length, computePlacementAndCoords]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (containerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const onScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
    };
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

  const openMenu = () => {
    const next = computePlacementAndCoords();
    if (next) setMenuCoords(next);
    setOpen(true);
  };

  const handleToggleOpen = () => {
    if (disabled) return;
    if (open) {
      setOpen(false);
    } else {
      openMenu();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        openMenu();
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

  // Arrow always matches placement direction:
  // - bottom: closed=down, open=up (rotate-180)
  // - top: closed=up (rotate-180), open=down
  const rotateArrow = (placement === "bottom") === open;

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`} onKeyDown={handleKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        data-placement={placement}
        onMouseEnter={() => {
          if (!open) computePlacementAndCoords();
        }}
        onFocus={() => {
          if (!open) computePlacementAndCoords();
        }}
        onClick={handleToggleOpen}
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
            rotateArrow ? "rotate-180" : ""
          }`}
        />
      </button>

      {open &&
        menuCoords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            dir="rtl"
            data-placement={menuCoords.placement}
            style={{
              top: menuCoords.top !== undefined ? `${menuCoords.top}px` : undefined,
              bottom: menuCoords.bottom !== undefined ? `${menuCoords.bottom}px` : undefined,
              left: `${menuCoords.left}px`,
              minWidth: `${menuCoords.minWidth}px`,
              maxWidth: `${menuCoords.maxWidth}px`,
            }}
            className={`fixed z-[70] ${menuWidthClass} bg-[#111726] border border-[#283548] rounded-lg shadow-[0_14px_34px_rgba(0,0,0,0.7)] overflow-hidden`}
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
                    className="w-full h-8 md:h-7 pr-7 pl-6 bg-[#080C17] border border-[#1E293B] focus:border-[#00D294] rounded-md text-[11.5px] text-[#F8FAFC] placeholder-[#64748B] focus:outline-none"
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

            <div style={{ maxHeight: `${menuCoords.maxHeight}px` }} className="overflow-y-auto py-1">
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
          </div>,
          document.body
        )}
    </div>
  );
};
