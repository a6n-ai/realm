// Mirrors relay-v2 core/audience-hook.ts (HookRecipient, AudiencePage); copied, not imported.
export type HookRecipient = {
  email: string;
  firstName?: string;
  lastName?: string;
  consent: "express" | "implied";
  consentAt: number;
};

export type AudiencePage = { recipients: HookRecipient[]; nextCursor: string | null };

export const HOOK_LIMIT = 500;
export const EMPTY_AUDIENCE_PAGE: AudiencePage = { recipients: [], nextCursor: null };

export function recipient(
  email: string,
  fullName: string | null,
  consent: HookRecipient["consent"],
  consentAt: number,
): HookRecipient {
  const name = fullName?.trim();
  const space = name?.indexOf(" ") ?? -1;
  return {
    email,
    ...(name
      ? {
          firstName: space < 0 ? name : name.slice(0, space),
          ...(space < 0 ? {} : { lastName: name.slice(space + 1).trim() }),
        }
      : {}),
    consent,
    consentAt,
  };
}
