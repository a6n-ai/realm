import { expect, type Response } from "@playwright/test";

/** The TanStack Worker marks every answer; a spec for a TanStack page fails when the Next Worker answered it. */
export const START_MARKER = "tiffin-grab-start";

export function expectServedByStart(response: Response | null) {
  expect(response, "navigation returned no response").not.toBeNull();
  expect(response!.headers()["x-served-by"]).toBe(START_MARKER);
}

export function expectNotServedByStart(response: Response | null) {
  expect(response?.headers()["x-served-by"]).toBeUndefined();
}
