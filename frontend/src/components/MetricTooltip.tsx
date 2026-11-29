import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface MetricTooltipProps {
  /** Optional short title displayed at the top of the popover */
  title?: React.ReactNode;
  /** Tooltip body (1-2 line explanation + concrete numerical example) */
  content: React.ReactNode;
  /** Trigger element (kept compact inline so layout height never shifts) */
  children: React.ReactNode;
  /**
   * When true (e.g., inside sortable <th> buttons), hover and focus open the tooltip
   * while clicking passes through to the parent button without toggling or nesting buttons.
   */
  disableClickToggle?: boolean;
  /** Additional classes for the trigger wrapper */
  className?: string;
  /** Preserve explicit dir on trigger if needed (e.g. "ltr" for IV/Delta/Theta/BS) */
  dir?: "rtl" | "ltr";
}

interface PopoverCoords {
  top: number;
  left: number;
  placement: "top" | "bottom";
  arrowLeft: number;
  ready: boolean;
}

const VIEWPORT_PADDING = 10;
const VERTICAL_GAP = 8;

export const MetricTooltip: React.FC<MetricTooltipProps> = ({
  title,
  content,
  children,
  disableClickToggle = false,
  className = "",
  dir,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords>({
    top: -9999,
    left: -9999,
    placement: "top",
    arrowLeft: 0,
    ready: false,
  });

  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const openedByAutoRef = useRef<number>(0);
  const tooltipId = useId();

  useLayoutEffect(() => {
    if (!open) {
      setCoords((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    const updatePosition = () => {
      const triggerEl = triggerRef.current;
      const popEl = popoverRef.current;
      if (!triggerEl || !popEl) return;

      const tr = triggerEl.getBoundingClientRect();
      const pr = popEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      const triggerCenterX = tr.left + tr.width / 2;
      const idealLeft = triggerCenterX - pr.width / 2;
      const maxLeft = Math.max(VIEWPORT_PADDING, vw - pr.width - VIEWPORT_PADDING);
      const clampedLeft = Math.max(VIEWPORT_PADDING, Math.min(idealLeft, maxLeft));

      const spaceAbove = tr.top - VIEWPORT_PADDING;
      const spaceBelow = vh - tr.bottom - VIEWPORT_PADDING;
      const preferTop = spaceAbove >= pr.height + VERTICAL_GAP || spaceAbove >= spaceBelow;

      let placement: "top" | "bottom" = preferTop ? "top" : "bottom";
      let top =
        placement === "top"
          ? tr.top - pr.height - VERTICAL_GAP
          : tr.bottom + VERTICAL_GAP;

      if (top < VIEWPORT_PADDING) {
        if (spaceBelow >= pr.height + VERTICAL_GAP) {
          placement = "bottom";
          top = tr.bottom + VERTICAL_GAP;
        } else {
          top = VIEWPORT_PADDING;
        }
      } else if (top + pr.height > vh - VIEWPORT_PADDING) {
        if (spaceAbove >= pr.height + VERTICAL_GAP) {
          placement = "top";
          top = tr.top - pr.height - VERTICAL_GAP;
        } else {
          top = Math.max(VIEWPORT_PADDING, vh - pr.height - VIEWPORT_PADDING);
        }
      }

      const arrowLeft = Math.max(
        14,
        Math.min(triggerCenterX - clampedLeft, Math.max(14, pr.width - 14)),
      );

      setCoords({
        top,
        left: clampedLeft,
        placement,
        arrowLeft,
        ready: true,
      });
    };

    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, title, content]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleScroll = () => {
      setOpen(false);
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("scroll", handleScroll, true);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open]);

  const openFromAuto = () => {
    if (!open) {
      openedByAutoRef.current = Date.now();
      setOpen(true);
    }
  };

  const closeTooltip = () => {
    openedByAutoRef.current = 0;
    setOpen(false);
  };

  const handleClick = (e: React.MouseEvent<HTMLSpanElement>) => {
    if (disableClickToggle) return;
    e.stopPropagation();
    // If hover/focus auto-opened the tooltip in the same tap/click gesture, keep it open.
    if (open && openedByAutoRef.current > 0 && Date.now() - openedByAutoRef.current < 300) {
      openedByAutoRef.current = 0;
      return;
    }
    openedByAutoRef.current = 0;
    setOpen((prev) => !prev);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLSpanElement>) => {
    if (disableClickToggle) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      if (open && openedByAutoRef.current > 0 && Date.now() - openedByAutoRef.current < 300) {
        openedByAutoRef.current = 0;
        return;
      }
      openedByAutoRef.current = 0;
      setOpen((prev) => !prev);
    }
  };

  return (
    <>
      <span
        ref={triggerRef}
        dir={dir}
        role={disableClickToggle ? undefined : "button"}
        tabIndex={disableClickToggle ? undefined : 0}
        aria-describedby={open ? tooltipId : undefined}
        aria-expanded={disableClickToggle ? undefined : open}
        onMouseEnter={openFromAuto}
        onMouseLeave={closeTooltip}
        onFocus={openFromAuto}
        onBlur={closeTooltip}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        className={`outline-none focus-visible:ring-1 focus-visible:ring-[#00D294]/70 rounded-sm ${
          disableClickToggle ? "" : "cursor-help"
        } ${className}`}
      >
        {children}
      </span>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            id={tooltipId}
            role="tooltip"
            dir="rtl"
            data-testid="metric-tooltip-popover"
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
            }}
            className={`fixed z-[60] max-w-[260px] w-max px-2.5 py-2 rounded-lg bg-[#111726] border border-[#283548] shadow-[0_12px_30px_rgba(0,0,0,0.65)] text-right text-[11px] leading-[1.6] text-[#F8FAFC] transition-opacity duration-150 ${
              coords.ready ? "opacity-100" : "opacity-0"
            }`}
          >
            {coords.ready && (
              <span
                aria-hidden="true"
                style={{ left: `${coords.arrowLeft}px` }}
                className={`absolute -translate-x-1/2 w-2 h-2 rotate-45 bg-[#111726] border-[#283548] ${
                  coords.placement === "top"
                    ? "-bottom-[5px] border-r border-b"
                    : "-top-[5px] border-l border-t"
                }`}
              />
            )}
            {title && (
              <div className="font-semibold text-[#F8FAFC] mb-0.5 border-b border-[#1E293B] pb-0.5 text-[11px]">
                {title}
              </div>
            )}
            <div className="text-[#CBD5E1] font-normal whitespace-normal">{content}</div>
          </div>,
          document.body,
        )}
    </>
  );
};

export interface HeaderTooltipSpec {
  title: string;
  content: React.ReactNode;
}

export const ANALYTICAL_HEADER_TOOLTIPS: Record<
  "breakeven" | "spread" | "leverage" | "iv" | "delta" | "bs",
  HeaderTooltipSpec
> = {
  breakeven: {
    title: "فاصله تا سربه‌سر (%)",
    content: (
      <>
        درصد رشد یا افت لازم در قیمت پایه تا سررسید برای سربه‌سر شدن خرید قرارداد؛ مثلاً{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          +8.5%
        </bdi>{" "}
        یعنی پایه باید{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          8.5%
        </bdi>{" "}
        رشد کند.
      </>
    ),
  },
  spread: {
    title: "اسپرد خرید و فروش (%)",
    content: (
      <>
        شکاف قیمتی بین بهترین تقاضا و عرضه نسبت به قیمت میانی؛ مثلاً زیر{" "}
        <bdi dir="ltr" className="text-[#00D294] font-medium">
          2%
        </bdi>{" "}
        نقدشوندگی عالی و بالای{" "}
        <bdi dir="ltr" className="text-[#FF667F] font-medium">
          5%
        </bdi>{" "}
        هزینه معامله بالاست.
      </>
    ),
  },
  leverage: {
    title: "اهرم واقعی (Effective Leverage)",
    content: (
      <>
        میزان تغییر درصدی قیمت اختیار به‌ازای{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          1%
        </bdi>{" "}
        نوسان سهم پایه؛ مثلاً{" "}
        <bdi dir="ltr" className="text-[#2DD4BF] font-medium">
          5.0x
        </bdi>{" "}
        یعنی با{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          1%
        </bdi>{" "}
        رشد پایه، آپشن حدود{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          5%
        </bdi>{" "}
        تغییر می‌کند.
      </>
    ),
  },
  iv: {
    title: "نوسان ضمنی (IV%)",
    content: (
      <>
        نوسان مورد انتظار بازار مستتر در قیمت فعلی آپشن؛ مثلاً{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          65%
        </bdi>{" "}
        در برابر نوسان تاریخی{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          45%
        </bdi>{" "}
        نشان‌دهنده گرانی نسبی قرارداد است.
      </>
    ),
  },
  delta: {
    title: "دلتا (Δ)",
    content: (
      <>
        حساسیت قیمت آپشن به{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          1
        </bdi>{" "}
        ریال تغییر سهم پایه؛ مثلاً{" "}
        <bdi dir="ltr" className="text-[#00D294] font-medium">
          0.60
        </bdi>{" "}
        در Call یعنی با{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          100
        </bdi>{" "}
        ریال رشد پایه، اختیار{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          60
        </bdi>{" "}
        ریال بالا می‌رود.
      </>
    ),
  },
  bs: {
    title: "اختلاف از بلک‌شولز (BS%)",
    content: (
      <>
        فاصله قیمت بازار از ارزش تئوریک بلک‌شولز؛ مقدار منفی (مثلاً{" "}
        <bdi dir="ltr" className="text-[#00D294] font-medium">
          -8.0%
        </bdi>
        ) یعنی ارزان‌تر از ارزش تئوریک و مثبت یعنی گران‌تر.
      </>
    ),
  },
};
