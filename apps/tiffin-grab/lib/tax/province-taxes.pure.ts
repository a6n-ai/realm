import { ValidationError } from "@foundry/commons";

export type ProvinceTaxes = Record<string, { name: string; ratePct: number }[]>;

export function assertProvinceTaxes(taxes: ProvinceTaxes): void {
  for (const [province, lines] of Object.entries(taxes)) {
    for (const l of lines) {
      if (!l.name?.trim()) throw new ValidationError(`Tax line for ${province} needs a name`);
      if (!(l.ratePct >= 0 && l.ratePct <= 100)) {
        throw new ValidationError(`Tax rate for ${province} must be between 0 and 100`);
      }
    }
  }
}
