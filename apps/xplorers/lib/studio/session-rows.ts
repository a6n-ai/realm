import { formatSessionTime } from "@/lib/sessions/format";
import type { SessionCategory } from "@/db/d1/schema/studio";

export type SessionRowSource = {
  publicId: string;
  classPublicId: string;
  title: string;
  category: SessionCategory;
  occursOn: string;
  startsAt: Date;
  remaining: number;
  capacity: number;
  published: boolean;
};

export const sessionRows = (items: SessionRowSource[], timeZone: string) =>
  items.map((item) => ({
    publicId: item.publicId,
    classPublicId: item.classPublicId,
    title: item.title,
    category: item.category,
    occursOn: item.occursOn,
    timeLabel: formatSessionTime(item.startsAt, timeZone),
    remaining: item.remaining,
    capacity: item.capacity,
    published: item.published,
  }));
