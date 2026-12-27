"use client";

import { useEffect } from "react";
import { showError } from "@foundry/ui/toast";

/** Toasts what a form action refused. Every run answers with a new state object, so the same refusal shows again. */
export function useActionError(state: { error?: string }) {
  useEffect(() => showError(state.error), [state]);
}
