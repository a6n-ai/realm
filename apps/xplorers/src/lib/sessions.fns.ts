import { createServerFn } from "@tanstack/react-start";
import { newSessionPageData, sessionDetailPageData, sessionsPageData } from "@/lib/studio/sessions.page-data";
import { studioSearch } from "@/lib/studio/search";
import { guard } from "./guarded";

const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 64) : undefined);

export const loadSessions = createServerFn({ method: "GET" })
  .validator(studioSearch)
  .handler(async ({ data }) => {
    await guard({ studioSession: ["read"] });
    return sessionsPageData(data);
  });

export const loadNewSession = createServerFn({ method: "GET" })
  .validator((raw: unknown) => {
    const s = (raw ?? {}) as Record<string, unknown>;
    return { date: text(s.date), class: text(s.class) };
  })
  .handler(async ({ data }) => {
    await guard({ studioSession: ["create"] });
    return newSessionPageData(data);
  });

export const loadSession = createServerFn({ method: "GET" })
  .validator((id: unknown) => {
    if (typeof id !== "string" || id.length > 64) throw new Error("Bad request");
    return id;
  })
  .handler(async ({ data }) => {
    await guard({ studioSession: ["read"] });
    return sessionDetailPageData(data);
  });
