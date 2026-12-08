import { isNotFound, isRedirect } from "@tanstack/react-router";
import { AppError } from "@foundry/commons";
import { isForbiddenError } from "../shims/next-navigation";

/** TanStack sends an error's message as is, so a database error would carry its SQL. */
export function maskedError(err: unknown): unknown {
  if (isRedirect(err) || isNotFound(err) || isForbiddenError(err) || err instanceof AppError) return err;
  return new Error("Something went wrong. Please try again.");
}
