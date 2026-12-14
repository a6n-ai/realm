import type { ChatMessage } from "@foundry/design-system";
import { day } from "../subscribe/support/parts";

const FAILED = "Something went wrong. Try again.";

/** A "system" chip with the Dubai date before the first message of each day. */
export function withDayChips<M extends { id: string; createdAt: number }>(messages: M[], toChat: (m: M) => ChatMessage): ChatMessage[] {
  let last = "";
  return messages.flatMap((m) => {
    const date = day(m.createdAt);
    const chip: ChatMessage[] = date === last ? [] : [{ id: `day-${date}`, kind: "system", body: date }];
    last = date;
    return [...chip, toChat(m)];
  });
}

/** `useMessageComposer` reports only thrown errors, so a refusal is thrown with its copy; a raw server error is never shown. */
export function composerAction(send: (form: FormData) => Promise<{ ok: true } | { ok: false; code: string }>, why: Record<string, string>) {
  return async (form: FormData): Promise<void> => {
    const res = await send(form).catch((err: unknown) => {
      throw new Error((err instanceof Error && why[err.message]) || FAILED, { cause: err });
    });
    if (!res.ok) throw new Error(why[res.code] ?? FAILED);
  };
}
