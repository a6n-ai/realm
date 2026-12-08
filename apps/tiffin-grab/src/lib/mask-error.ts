import { isNotFound, isRedirect } from "@tanstack/react-router";
import { AppError } from "@foundry/commons";
import { isForbiddenError } from "../shims/next-navigation";

/** What a failed server function may tell the browser: TanStack sends an error's message as it is, so a database error
 *  would carry its SQL. The app's own AppError sentences are written for people; Next's production build hid even those. */
export function maskedError(err: unknown): unknown {
  if (isRedirect(err) || isNotFound(err) || isForbiddenError(err) || err instanceof AppError) return err;
  return new Error("Something went wrong. Please try again.");
}
