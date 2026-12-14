import type { UploadImageType } from "@foundry/commons/util/image-sniff";

export type StoredAttachment = {
  key: string;
  thumbKey: string;
  name: string;
  type: UploadImageType;
  size: number;
};

export type DayHours = { open: string; close: string };

// days[0] is Sunday. A null day is closed.
export type SupportHours = { days: (DayHours | null)[]; replyWithinHours: number | null };
