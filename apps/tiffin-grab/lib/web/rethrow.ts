// Apart from navigation.ts so server code that only needs it keeps working when a test mocks "@/lib/web/navigation".
import { isNotFound, isRedirect } from "@tanstack/react-router";

export const FORBIDDEN_MESSAGE = "NEXT_FORBIDDEN";

/** True for the error forbidden() throws, also after a server function serialized it to a plain object. */
export function isForbiddenError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { message?: unknown }).message === FORBIDDEN_MESSAGE;
}

/** Next's unstable_rethrow: let control-flow errors through a catch block. */
export function unstable_rethrow(error: unknown): void {
  if (isRedirect(error) || isNotFound(error) || isForbiddenError(error)) throw error;
}
