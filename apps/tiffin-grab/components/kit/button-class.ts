// No "use client", so server components can style links as kit buttons.
import { cn, FOCUS, FONT, SPRING } from "./cn";

export type ButtonVariant = "primary" | "outline" | "quiet" | "ghost" | "danger" | "hero" | "glass" | "glass-prominent";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "c-surface border-transparent bg-primary text-[var(--primary-foreground,#fff)] hover:bg-[color-mix(in_oklch,var(--primary)_86%,black)]",
  hero:
    "border-primary bg-primary text-[var(--primary-foreground,#fff)] shadow-[0_12px_30px_-8px_color-mix(in_oklch,var(--primary)_70%,transparent)] hover:bg-[color-mix(in_oklch,var(--primary)_86%,black)]",
  // No outlines. The fill is a wash of the text colour, so it reads a step off any background.
  outline: "c-surface border-transparent bg-foreground/11 text-foreground hover:bg-foreground/16",
  quiet: "c-surface border-transparent bg-foreground/8 text-foreground hover:bg-foreground/13",
  ghost: "border-transparent bg-transparent text-foreground hover:bg-muted",
  glass: "c-liquid text-foreground",
  "glass-prominent": "c-liquid-tint text-[var(--primary-foreground,#fff)]",
  danger: "border-[#be123c] bg-transparent text-[#be123c] hover:bg-[#be123c1a] dark:border-[#fda4af] dark:text-[#fda4af] dark:hover:bg-[#fda4af1a]",
};

export function buttonClass({ variant = "outline", size = "md", blocked, className }: { variant?: ButtonVariant; size?: "md" | "lg"; pill?: boolean; blocked?: boolean; className?: string }) {
  const hero = variant === "hero";
  return cn(
    FONT,
    FOCUS,
    // min-w-fit: a flex row may stretch a button but never squeeze it under its label.
    "inline-flex min-w-fit select-none items-center justify-center gap-2 border-[1.5px] font-semibold [touch-action:manipulation] [-webkit-tap-highlight-color:transparent] transition-[transform,background-color,opacity] duration-150 active:scale-[.97] motion-reduce:transition-none motion-reduce:active:scale-100",
    SPRING,
    "rounded-full",
    hero ? "px-[22px] text-subhead" : "px-4",
    size === "lg"
      ? (hero ? "min-h-[52px] tracking-normal" : "min-h-[50px] text-body tracking-[-0.022em]")
      : (hero ? "min-h-[44px]" : "min-h-[44px] text-subhead"),
    VARIANT[variant],
    !blocked && (variant === "primary" || variant === "hero") && "hover:-translate-y-px",
    blocked && "opacity-45 shadow-none",
    className,
  );
}
