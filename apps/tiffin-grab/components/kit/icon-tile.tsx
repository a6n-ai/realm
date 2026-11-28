import type { ReactNode } from "react";
import { cn } from "./cn";

// iOS system colours, as on the Settings rows: a white glyph on a rounded square tells sections apart at a glance.
const TINT = {
  blue: "bg-[#007AFF]",
  green: "bg-[#34C759]",
  teal: "bg-[#30B0C7]",
  indigo: "bg-[#5856D6]",
  orange: "bg-[#FF9500]",
  pink: "bg-[#FF2D55]",
  red: "bg-[#FF3B30]",
  purple: "bg-[#AF52DE]",
  brown: "bg-[#A2845E]",
  cyan: "bg-[#32ADE6]",
  mint: "bg-[#00C7BE]",
  yellow: "bg-[#FFCC00] !text-[#3D2E00]",
  gray: "bg-[#8E8E93]",
  // Brand tones for glass tiles: Health emerald, citrus (Tailwind orange-400), TiffinGrab saffron and forest.
  emerald: "bg-[oklch(59.6%_0.145_163.225)]",
  citrus: "bg-[oklch(75%_0.183_55.934)]",
  saffron: "bg-[#FB801C]",
  forest: "bg-[#2A5440]",
} as const;

export type IconTint = keyof typeof TINT;

const SIZE = {
  md: "size-8 rounded-lg [&_svg]:size-[18px]",
  lg: "size-10 rounded-xl [&_svg]:size-5",
  xl: "size-14 rounded-2xl [&_svg]:size-8",
} as const;

/** Settings-style icon: white glyph on an iOS-coloured rounded square. `lg` for cards, default for list rows, `xl` for landing features.
 *  `glass` is the Apple app-icon look (.icon-glass in globals.css): squircle, tone gradient, top highlight, inner rim. */
export function IconTile({ tint, size = "md", glass = false, className, children }: { tint: IconTint; size?: keyof typeof SIZE; glass?: boolean; className?: string; children: ReactNode }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center text-white [&_svg]:shrink-0",
        SIZE[size],
        TINT[tint],
        glass && "icon-glass",
        className,
      )}
    >
      {children}
    </span>
  );
}
