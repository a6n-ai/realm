"use client";

import { useEffect } from "react";
import { promptReloadIfStale, isStaleActionResponse } from "@foundry/ui/stale-deploy";

export function StaleDeployReloader() {
  useEffect(() => {
    const maybeToast = (message: string) => void promptReloadIfStale(message);
    // Server actions go through fetch, so this catches a stale tab even when the caller swallows the error.
    const originalFetch = window.fetch;
    window.fetch = async (input, init) => {
      const res = await originalFetch(input, init);
      if (isStaleActionResponse(init, res)) maybeToast("Failed to find Server Action");
      return res;
    };
    const onRejection = (e: PromiseRejectionEvent) =>
      maybeToast(String((e.reason as { message?: string })?.message ?? e.reason ?? ""));
    const onError = (e: ErrorEvent) => maybeToast(String(e.message ?? ""));

    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("error", onError);
    return () => {
      window.fetch = originalFetch;
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("error", onError);
    };
  }, []);

  return null;
}
