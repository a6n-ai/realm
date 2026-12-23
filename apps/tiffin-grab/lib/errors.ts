import { AppError, ValidationError } from "@foundry/commons";

/** The row changed or already exists (stale edit, duplicate key); the caller should reload or rename. */
export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, 409);
  }
}

export class WrongCategoryWeekError extends ValidationError {
  constructor() {
    super("This menu week is for another plan.");
  }
}

export class MealRuleViolationError extends ValidationError {
  constructor(
    message: string,
    readonly rulePublicId: string,
  ) {
    super(message);
  }
}

export class DeliveryOptionCategoryError extends ValidationError {
  constructor() {
    super("This delivery option is for another plan.");
  }
}
