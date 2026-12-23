import { useFormatMoney } from "@/components/app-currency";
import Link from "@/lib/web/link";
import { Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { cn, FONT, FOCUS } from "./cn";

export function NavPill({ href, active, children, className }: { href: string; active?: boolean; children: ReactNode; className?: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        FONT,
        FOCUS,
        "relative inline-flex h-11 items-center rounded-full px-4 text-sm font-semibold transition-[background-color,color,transform] duration-150 [touch-action:manipulation] active:scale-[.97] hover:-translate-y-px motion-reduce:transition-none motion-reduce:transform-none",
        // A cue that doesn't rely on colour alone.
        active
          ? "bg-[var(--primary-wash,#FBE3D2)] text-[var(--pill-ink,#B5430B)] after:absolute after:bottom-1.5 after:left-1/2 after:h-0.5 after:w-4 after:-translate-x-1/2 after:rounded-full after:bg-current dark:text-[var(--pill-ink-dark,#FFB877)]"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
        className,
      )}
    >
      {children}
    </Link>
  );
}

/** The only entry point to Finances (/me/wallet). */
export function CoinChip({ href, balance, value, active }: { href: string; balance: number | string; /** null/absent = no coin rate. */ value?: number | null; active?: boolean }) {
  const format = useFormatMoney();
  const money = value == null ? null : format(value);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={`Finances, ${balance} coins${money ? `, worth ${money}` : ""}`}
      className={cn(
        FONT,
        FOCUS,
        "inline-flex h-11 items-center gap-1.5 rounded-full border border-transparent px-3.5 text-subhead font-semibold tabular-nums [touch-action:manipulation] transition-[background-color,transform] duration-150 active:scale-[.97] motion-reduce:transform-none",
        active ? "bg-[var(--primary-wash,#FBE3D2)] text-[var(--pill-ink,#B5430B)] dark:text-[var(--pill-ink-dark,#FFB877)]" : "c-liquid",
      )}
    >
      <Wallet aria-hidden className="size-5 text-primary" />
      {balance}
      {money ? <span className="hidden text-footnote font-medium text-muted-foreground sm:inline">{money}</span> : null}
    </Link>
  );
}
