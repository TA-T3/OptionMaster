import React from "react";

export interface SegmentedItem<T extends string> {
  value: T;
  label: string;
  badge?: string | number;
  badgeTone?: "default" | "bull" | "bear" | "warn";
}

interface SegmentedControlProps<T extends string> {
  value: T;
  items: Array<SegmentedItem<T>>;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  ariaLabel?: string;
}

export function SegmentedControl<T extends string>({
  value,
  items,
  onChange,
  size = "sm",
  ariaLabel,
}: SegmentedControlProps<T>) {
  const padClass =
    size === "sm"
      ? "px-2.5 min-w-[44px] md:min-w-0 justify-center min-h-[40px] md:min-h-0 md:h-6 text-[11.5px] md:text-[11px]"
      : "px-3 min-h-[40px] md:min-h-0 md:h-7 text-[12px]";

  const badgeToneClass = (tone: SegmentedItem<T>["badgeTone"]) => {
    if (tone === "bull") return "bg-[#26A69A]/15 text-[#26A69A] border-[#26A69A]/30";
    if (tone === "bear") return "bg-[#EF5350]/15 text-[#EF5350] border-[#EF5350]/30";
    if (tone === "warn") return "bg-[#D99B26]/15 text-[#D99B26] border-[#D99B26]/30";
    return "bg-[#161C27] text-[#8B949E] border-[#232B39]";
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex max-w-full overflow-x-auto flex-nowrap items-center bg-[#0B0E14] border border-[#232B39] rounded p-0.5 gap-0.5"
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={`${padClass} shrink-0 rounded-[3px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
              active
                ? "bg-[#3B82F6] text-white"
                : "text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#161C27]"
            }`}
          >
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={`px-1.5 py-0 text-[10px] rounded border t-num ${
                  active
                    ? "bg-[#0B0E14]/55 text-[#F8FAFC] border-[#0B0E14]/75 font-semibold"
                    : badgeToneClass(item.badgeTone)
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
