import { ValidationError } from "@foundry/commons";

/**
 * New plans are for one person: one phone, one running plan, one eater. Checkout and the staff
 * order path call this before createOrder; createOrder itself still builds the few multi-person
 * plans migrated from WordPress (and their tests).
 */
export function assertOnePerson(input: { selections: { persons?: number } }): void {
  if (input.selections.persons !== 1) throw new ValidationError("A plan is for one person. Each person needs their own account.");
}
