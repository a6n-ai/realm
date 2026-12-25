import { ValidationError } from "@foundry/commons";

/**
 * @foundry/crm wallet forms print a thrown message only for a ValidationError. What the server sends is already safe to
 * read (masked there), but its name and status are lost on the way. A TypeError is a failed fetch: left for the form's
 * own fallback.
 */
export function shownError<I>(save: (input: I) => Promise<unknown>) {
  return async (input: I): Promise<void> => {
    try {
      await save(input);
    } catch (e) {
      if (e instanceof Error && !(e instanceof TypeError)) throw new ValidationError(e.message);
      throw e;
    }
  };
}
