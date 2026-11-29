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
    if (tone === "bull") return "bg-[#00D294]/15 text-[#00D294] border-[#00D294]/30";
    if (tone === "bear") return "bg-[#FF667F]/15 text-[#FF667F] border-[#FF667F]/30";
    if (tone === "warn") return "bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/30";
    return "bg-[#141C2E] text-[#90A1B9] border-[#1E293B]";
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex max-w-full overflow-x-auto flex-nowrap items-center bg-[#080C17] border border-[#1E293B]/85 rounded-md p-0.5 gap-0.5"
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
            className={`${padClass} shrink-0 rounded-md border font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D294] ${
              active
                ? "bg-[#00D294]/[0.14] text-[#34F5B5] border-[#00D294]/45 shadow-[0_0_12px_-4px_rgba(0,210,148,0.35)]"
                : "border-transparent text-[#90A1B9] hover:text-[#F8FAFC] hover:bg-[#141C2E]"
            }`}
          >
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={`px-1.5 py-0 text-[10px] rounded-md border t-num ${
                  active
                    ? "bg-[#00D294]/20 text-[#A7F3D0] border-[#00D294]/35 font-semibold"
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
