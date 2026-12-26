import { ValidationError } from "@foundry/commons/errors";
import { type ChatMessage, makeImageThumbnail } from "@foundry/design-system";
import type { MessageKind } from "../../lib/tickets/schemas";
import type { StoredAttachment } from "../../lib/tickets/types";
import { day } from "../subscribe/support/parts";

const FAILED = "Something went wrong. Try again.";
export const NOT_AN_IMAGE = "That file is not a photo we can read. Choose a PNG, JPEG, WebP or GIF.";
export const TOO_LARGE = "Those photos are too large. Attach fewer or smaller ones.";
const SIZE_ERROR = /\b(?:411|413)\b|request too large|entity too large|payload too large|length required/i;

/** The composer hook shows only a ValidationError's message, so every composer passes this as `makeThumbnail`. */
export async function thumbnailOrExplain(file: File, make: (f: File) => Promise<File> = makeImageThumbnail): Promise<File> {
  return make(file).catch((err: unknown) => {
    throw Object.assign(new ValidationError(NOT_AN_IMAGE), { cause: err });
  });
}

export type ChatAttachment = NonNullable<ChatMessage["attachments"]>[number];

export function toAttachments(messageId: string, attachments: StoredAttachment[]): ChatAttachment[] {
  return attachments.map((a, n) => ({
    thumbUrl: `/api/tickets/files/${messageId}/${n}?thumb=1`,
    href: `/api/tickets/files/${messageId}/${n}`,
    name: a.name,
  }));
}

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
      const msg = err instanceof Error ? err.message : "";
      throw Object.assign(new ValidationError(why[msg] ?? (SIZE_ERROR.test(msg) ? TOO_LARGE : FAILED)), { cause: err });
    });
    if (!res.ok) throw new ValidationError(why[res.code] ?? FAILED);
  };
}

/** A photo picked for an internal note must never go out to the customer, or the other way round. */
export function dropPicksAcrossNote(
  composer: { files: File[]; addFiles: (picked: FileList | null) => void; removeFile: (i: number) => void },
  from: MessageKind,
  to: MessageKind,
) {
  if ((from === "note") === (to === "note")) return;
  // An empty pick is the hook's only way to clear its error. It re-sets the old files, so it goes before the removes.
  composer.addFiles([] as unknown as FileList);
  composer.files.forEach(() => composer.removeFile(0));
}

/** Removing a photo also clears a stale "Attach up to 4 images". The hook has no reset, so an empty pick clears its error first. */
export function removePick(composer: { addFiles: (picked: FileList | null) => void; removeFile: (i: number) => void }, i: number) {
  composer.addFiles([] as unknown as FileList);
  composer.removeFile(i);
}
