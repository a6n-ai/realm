"use client";
import { useState } from "react";

import { NETWORK_CLIENT_ERROR, sanitizeClientError } from "@foundry/commons/util/client-error";

type Result = { ok: true; message?: string } | { error: string };

export function useCommit(onDone: (message?: string) => void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<Result>, success: (r: { message?: string }) => string) => {
    setPending(true);
    setError(null);
    try {
      const r = await action();
      if ("error" in r) setError(sanitizeClientError(r.error));
      else onDone(success(r));
    } catch {
      setError(NETWORK_CLIENT_ERROR);
    } finally {
      setPending(false);
    }
  };
  return { pending, error, run };
}
