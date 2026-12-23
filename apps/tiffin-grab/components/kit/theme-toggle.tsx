"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "@foundry/themes";
import { cn, FOCUS } from "./cn";

const ORDER = ["light", "dark", "system"] as const;
type Mode = (typeof ORDER)[number];
const ICON = { light: Sun, dark: Moon, system: Monitor };

interface ThemeToggleProps {
  value?: Mode;
  onChange?: (next: Mode) => void;
  className?: string;
  lightDark?: boolean;
}

/** Controlled props exist for the style guide and tests. */
// Without a ThemeProvider useTheme throws, and the toggle renders nothing; the hook still runs, so hook order holds.
function useThemeIfAny() {
  try {
    return useTheme();
  } catch {
    return null;
  }
}

export function ThemeToggle(props: ThemeToggleProps) {
  const ctx = useThemeIfAny();
  if (!ctx && props.value == null) return null;
  // The server can't know the theme, so both icons render and the html "dark" class picks: markup always matches.
  if (props.lightDark) {
    return (
      <button
        type="button"
        aria-label="Switch between light and dark"
        onClick={() => (props.onChange ?? ctx?.setTheme)?.(document.documentElement.classList.contains("dark") ? "light" : "dark")}
        className={cn(FOCUS, "group relative grid size-11 place-items-center overflow-hidden c-surface rounded-full bg-foreground/10 [touch-action:manipulation] transition-[background-color,border-color,transform] duration-150 hover:border-primary hover:bg-muted active:scale-90 motion-reduce:transition-none", props.className)}
      >
        <Sun aria-hidden className="col-start-1 row-start-1 size-[18px] transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:rotate-45 dark:-rotate-90 dark:scale-0 dark:opacity-0 motion-reduce:transition-none" />
        <Moon aria-hidden className="col-start-1 row-start-1 size-[18px] rotate-90 scale-0 opacity-0 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] dark:rotate-0 dark:scale-100 dark:opacity-100 dark:group-hover:-rotate-12 motion-reduce:transition-none" />
      </button>
    );
  }
  const current = (props.value ?? (ctx?.theme as Mode)) || "system";
  const next = ORDER[(ORDER.indexOf(current) + 1) % ORDER.length];
  const Icon = ICON[current];
  return (
    <button
      type="button"
      aria-label={`Theme: ${current}. Switch to ${next}`}
      onClick={() => (props.onChange ?? ctx?.setTheme)?.(next)}
      className={cn(FOCUS, "grid size-11 place-items-center c-surface rounded-full bg-foreground/10 [touch-action:manipulation] transition-[background-color,border-color,transform] duration-150 hover:border-primary hover:bg-muted active:scale-[.97] motion-reduce:transition-none", props.className)}
    >
      <Icon aria-hidden className="size-[18px]" />
    </button>
  );
}
