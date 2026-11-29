import React from "react";

interface TerminalSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  id?: string;
  disabled?: boolean;
}

export const TerminalSwitch: React.FC<TerminalSwitchProps> = ({
  checked,
  onChange,
  label,
  id,
  disabled = false,
}) => {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 min-h-[40px] md:min-h-0 py-2 md:py-0 px-1 md:px-0 cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:ring-offset-1 focus-visible:ring-offset-[#0B0E14]"
    >
      <span
        className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border transition-colors duration-150 ${
          checked
            ? "bg-[#3B82F6] border-[#3B82F6]"
            : "bg-[#161C27] border-[#2D3748]"
        }`}
      >
        <span
          className={`inline-block h-3 w-3 rounded-full bg-[#E6EDF3] transition-transform duration-150 ${
            checked ? "-translate-x-4" : "-translate-x-0.5"
          }`}
        />
      </span>
      {label && <span className="text-[11px] text-[#CBD5E1] whitespace-nowrap">{label}</span>}
    </button>
  );
};
