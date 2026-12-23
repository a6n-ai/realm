import { expect, type Response } from "@playwright/test";

/** The TanStack Worker marks every answer, so a spec can tell it was this Worker that answered. */
export const START_MARKER = "tiffin-grab-start";

export function expectServedByStart(response: Response | null) {
  expect(response, "navigation returned no response").not.toBeNull();
  expect(response!.headers()["x-served-by"]).toBe(START_MARKER);
}
