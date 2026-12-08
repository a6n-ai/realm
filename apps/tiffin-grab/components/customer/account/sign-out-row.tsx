"use client";

import { LogOut } from "lucide-react";
import { signOut } from "@/lib/auth/client";
import { cn, FONT, FOCUS } from "@/components/kit/cn";

export function SignOutRow() {
  return (
    <button
      type="button"
      onClick={() => void signOut()}
      className={cn(FONT, FOCUS, "flex min-h-12 w-full items-center justify-center gap-2 px-4 text-subhead font-semibold text-[var(--destructive,#C0392B)] transition-colors [touch-action:manipulation] active:bg-muted")}
    >
      <LogOut aria-hidden className="size-[18px]" />
      Sign out
    </button>
  );
}
