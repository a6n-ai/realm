import { createServerFn } from "@tanstack/react-start";
import { overviewPageData } from "@/lib/overview/overview.page-data";
import { staffSession } from "./guarded";

// The router parses `?week=1` into a number; only text is a filter.
const text = (value: unknown) => (typeof value === "string" ? value : undefined);

export const loadOverview = createServerFn({ method: "GET" })
  .validator((search: { type?: unknown; week?: unknown }) => ({ type: text(search.type), week: text(search.week) }))
  .handler(async ({ data }) => {
    const { session } = await staffSession();
    return overviewPageData(session, data);
  });
