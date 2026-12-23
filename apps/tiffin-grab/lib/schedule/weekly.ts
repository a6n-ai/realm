import { ValidationError } from "@foundry/commons";

/** A weekly option delivers once a week and that drop carries the whole week. The one place the predicate lives. */
export function isWeeklyOption(option: { weekdays: readonly string[] | null | undefined }): boolean {
  return option.weekdays?.length === 1;
}

export class PartialWeeklyDropError extends ValidationError {
  constructor(message = "A weekly drop is held or paused as a whole.") {
    super(message);
    this.name = "PartialWeeklyDropError";
  }
}
