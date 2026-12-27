import { toast } from "@foundry/ui/toast";
import { act, waitFor } from "@testing-library/react";

/** Waits for a toast that says `text`, then clears it so the next check starts clean. */
export async function expectToast(text: string | RegExp) {
  await waitFor(() => {
    const shown = toast.toasts().map((t) => String(t.title));
    if (!shown.some((s) => (typeof text === "string" ? s === text : text.test(s)))) throw new Error(`No toast says ${text}. Shown: ${JSON.stringify(shown)}`);
  });
  act(() => toast.dismiss());
}
