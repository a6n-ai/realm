import type { EmailEventType, EmailStream } from "@relay/email";

export type Volume = Partial<Record<EmailEventType, number>>;
export interface VolumeRow {
  event: string | null;
  campaign: boolean;
  send: number;
  delivery: number;
  delivery_delay: number;
  open: number;
  click: number;
  bounce: number;
  complaint: number;
  reject: number;
  rendering_failure: number;
}

const KEYS = ["send", "delivery", "delivery_delay", "open", "click", "bounce", "complaint", "reject", "rendering_failure"] as const;

/** Campaign sends use the marketing stream; otherwise the event's tracked setting picks the stream. */
export function rollupVolume(rows: VolumeRow[], tracked: Set<string>, streams: EmailStream[]): Record<string, Volume> {
  const out: Record<string, Volume> = Object.fromEntries(streams.map((s) => [s.id, {}]));
  for (const r of rows) {
    const kind = r.campaign ? "marketing" : r.event && tracked.has(r.event) ? "tracked" : "untracked";
    const stream = streams.find((s) => s.kind === kind);
    if (!stream) continue;
    const v = out[stream.id]!;
    for (const k of KEYS) if (r[k] > 0) v[k] = (v[k] ?? 0) + r[k];
  }
  return out;
}
