"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "@/lib/web/navigation";
import type { PlanType } from "@/db/schema/enums";

/** The customer layout resolved the mode before this page did (the cookie can change between them); one refresh brings the shell's theme in line. */
export function ModeSync({ mode }: { mode: PlanType }) {
  const router = useRouter();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    const shown = document.querySelector<HTMLElement>(".customer-app[data-mode]")?.dataset.mode;
    if (shown && shown !== mode) {
      done.current = true;
      router.refresh();
    }
  }, [mode, router]);
  return null;
}
