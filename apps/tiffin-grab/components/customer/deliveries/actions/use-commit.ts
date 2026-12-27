"use client";
import { useState } from "react";

import { NETWORK_CLIENT_ERROR, sanitizeClientError } from "@foundry/commons/util/client-error";
import { showError } from "@foundry/ui/toast";

type Result = { ok: true; message?: string } | { error: string };

export function useCommit(onDone: (message?: string) => void) {
  const [pending, setPending] = useState(false);
  const run = async (action: () => Promise<Result>, success: (r: { message?: string }) => string) => {
    setPending(true);
    try {
      const r = await action();
      if ("error" in r) showError(sanitizeClientError(r.error));
      else onDone(success(r));
    } catch {
      showError(NETWORK_CLIENT_ERROR);
    } finally {
      setPending(false);
    }
  };
  return { pending, run };
}
