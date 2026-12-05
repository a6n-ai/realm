import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { buildUnsubscribeUrl } from "@relay/engine";
import type { TemplateSortColumn } from "@/components/notifications/template-columns";
import type { TemplateStatus } from "@/components/notifications/template-list";
import { appEvent } from "@/db/schema";
import { can } from "@/lib/auth/guards";
import { campaignConfig } from "@/lib/notifications/campaign-config";
import { availableVariables, type AppEvent } from "@/lib/notifications/event-entities";
import { HIDDEN_EVENTS } from "@/lib/notifications/events";
import { listSystemCampaigns } from "@/lib/notifications/lists";
import { ensureMenuReminder } from "@/lib/notifications/menu-reminder";
import { listTemplates, sampleMap } from "@/lib/notifications/notification-template.service";
import { getAppSettings } from "@/lib/settings";

const CHANNEL_ORDER = ["email", "in_app", "sms", "whatsapp"];

async function templateItems(): Promise<{ items: TemplateStatus[]; configured: number }> {
  const all = await listTemplates();

  // event → channel → set of locales (enabled templates only), plus latest update.
  const agg = new Map<string, { channels: Map<string, Set<string>>; updated: number }>();
  for (const t of all) {
    if (!t.enabled) continue;
    const e = agg.get(t.event) ?? { channels: new Map<string, Set<string>>(), updated: 0 };
    const set = e.channels.get(t.channel) ?? new Set<string>();
    set.add(t.locale);
    e.channels.set(t.channel, set);
    e.updated = Math.max(e.updated, t.updatedAt ?? 0);
    agg.set(t.event, e);
  }

  const items: TemplateStatus[] = appEvent.enumValues
    .filter((ev) => !HIDDEN_EVENTS.includes(ev))
    .map((event) => {
      const e = agg.get(event);
      const channels = e
        ? [...e.channels.entries()]
            .map(([channel, locales]) => ({ channel, locales: [...locales].sort() }))
            .sort((a, b) => CHANNEL_ORDER.indexOf(a.channel) - CHANNEL_ORDER.indexOf(b.channel))
        : [];
      return { event, channels, updatedAt: e?.updated || null };
    });

  const configured = items.filter((i) => i.channels.length > 0).length;
  return { items, configured };
}

export async function templateListPageData(search: Record<string, string | undefined>) {
  const sort: SortState<TemplateSortColumn> = parseSort(search, ["event", "channels", "updated"], { column: "event", dir: "asc" });
  const { items, configured } = await templateItems();

  // Data is aggregated in-memory from the event enum (no Drizzle query to
  // orderBy), so the sort is applied to the array here, server-side, before the
  // client list renders it.
  const dir = sort.dir === "asc" ? 1 : -1;
  const sorted = items.toSorted((a, b) => {
    const d =
      sort.column === "event"
        ? a.event.localeCompare(b.event)
        : sort.column === "channels"
          ? a.channels.length - b.channels.length
          : (a.updatedAt ?? 0) - (b.updatedAt ?? 0);
    return d * dir;
  });

  return { items: sorted, sort, configured };
}

/** Null without notification:write: reading this seeds the menu reminder, so it keeps its own check. */
export async function bulkTemplatesPageData() {
  if (!(await can({ notification: ["write"] }))) return null;
  // Seeded on first view so staff can review the copy before the first send.
  await ensureMenuReminder();
  const [rows, { timezone }] = await Promise.all([listSystemCampaigns(), getAppSettings()]);
  return { rows: rows.map((r) => ({ ...r, counts: (r.counts ?? {}) as Record<string, number> })), timeZone: timezone };
}

export const isTemplateEvent = (event: string) => appEvent.enumValues.includes(event as AppEvent) && !HIDDEN_EVENTS.includes(event);

export async function templatePageData(event: string) {
  if (!isTemplateEvent(event)) return null;

  const all = await listTemplates();
  const initial = all
    .filter((t) => t.event === event)
    .map((t) => ({
      channel: t.channel as "email" | "in_app",
      locale: t.locale as "en" | "fr",
      subject: t.subject,
      body: t.body ?? "",
      html: t.html ?? "",
      text: t.text ?? "",
      enabled: t.enabled,
      revision: t.revision,
    }));

  const config = await campaignConfig();
  const footer = config
    ? {
        url: buildUnsubscribeUrl(config.unsubscribe.baseUrl, config.unsubscribe.secret, "preview@example.com"),
        sender: config.sender.name,
        address: config.sender.postalAddress,
      }
    : undefined;

  return { event, variables: availableVariables(event as AppEvent), samples: sampleMap(event as AppEvent), initial, footer };
}
