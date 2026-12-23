"use client";
import { pillClass } from "../../_leads/pill";

type Opt = { value: string; label: string };

/** Single-choice pills (radiogroup). `readOnly` shows the selection without letting it change. */
export function PillChoice({
  label, options, value, onChange, readOnly = false, disabled = false,
}: {
  label: string;
  options: Opt[];
  value: string | string[];
  onChange?: (v: string) => void;
  readOnly?: boolean;
  disabled?: boolean;
}) {
  const picked = [value].flat();
  const shown = readOnly ? options.filter((o) => picked.includes(o.value)) : options;
  const first = shown.find((o) => picked.includes(o.value))?.value ?? shown[0]?.value;
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {shown.map((o) => {
        const on = picked.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={o.value === first ? 0 : -1}
            disabled={disabled || readOnly}
            onClick={() => onChange?.(o.value)}
            onKeyDown={(e) => {
              if (readOnly) return;
              const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              const next = shown[(shown.findIndex((x) => x.value === o.value) + step + shown.length) % shown.length];
              onChange?.(next.value);
              (e.currentTarget.parentElement?.querySelector(`[data-v="${CSS.escape(next.value)}"]`) as HTMLElement | null)?.focus();
            }}
            data-v={o.value}
            className={pillClass(on, "disabled:cursor-default disabled:opacity-100")}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
