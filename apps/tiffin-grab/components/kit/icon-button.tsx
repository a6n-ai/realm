import Link from "@/lib/web/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn, FONT, FOCUS } from "./cn";

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  "aria-label": string;
  href?: string;
  /** Touch relies on the label. */
  tip?: string;
  bare?: boolean;
  children: ReactNode;
}

function Tip({ text }: { text: string }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2 translate-y-1 whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1 text-caption font-medium text-background opacity-0 shadow-md transition-[opacity,transform] duration-150 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 motion-reduce:transition-none"
    >
      {text}
    </span>
  );
}

export function IconButton({ href, className, children, type = "button", tip, bare, ...rest }: Props) {
  const cls = cn(
    FONT,
    FOCUS,
    "grid size-11 shrink-0 cursor-pointer place-items-center rounded-full [touch-action:manipulation] transition-[background-color,color,transform] duration-150 active:scale-[.96] motion-reduce:transition-none",
    bare
      ? "text-muted-foreground hover:text-foreground"
      // One fill: two stacked translucent layers anti-alias separately and read as a ring on retina.
      : "bg-foreground/14 text-foreground hover:bg-foreground/19",
    tip && "group relative",
    className,
  );
  if (href) {
    return (
      <Link href={href} aria-label={rest["aria-label"]} className={cls}>
        {children}
      </Link>
    );
  }
  return (
    <button {...rest} type={type} className={cls}>
      {children}
      {tip && <Tip text={tip} />}
    </button>
  );
}

export function Divider({ className }: { className?: string }) {
  return <hr className={cn("border-0 border-t border-border", className)} />;
}
