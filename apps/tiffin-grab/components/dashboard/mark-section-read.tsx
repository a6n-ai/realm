"use client";

import { useEffect, useRef } from "react";
import { markReadAction } from "@/lib/services/section-seen.actions";
import type { Section } from "@/lib/services/section-seen.service.d1";
import { SECTION_READ_EVENT } from "./app-sidebar";

// No router.refresh(): it re-rendered the whole layout and refetched every query just to hide one dot.
export function MarkSectionRead({ section }: { section: Section }) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    void markReadAction(section).then(() =>
      window.dispatchEvent(new CustomEvent(SECTION_READ_EVENT, { detail: section })),
    );
  }, [section]);
  return null;
}
