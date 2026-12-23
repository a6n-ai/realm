import { createServerFn } from "@tanstack/react-start";
import { classesPageData, editClassPageData, newClassPageData } from "@/lib/studio/classes.page-data";
import { studioSearch, type StudioSearch } from "@/lib/studio/search";
import { guard } from "./guarded";

export const loadClasses = createServerFn({ method: "GET" })
  .validator(studioSearch)
  .handler(async ({ data }) => {
    await guard({ studioSession: ["read"] });
    return classesPageData(data);
  });

export const loadNewClass = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ studioSession: ["create"] });
  return newClassPageData();
});

export const loadEditClass = createServerFn({ method: "GET" })
  .validator((raw: unknown): { id: string; search: StudioSearch } => {
    const { id, search } = (raw ?? {}) as { id?: unknown; search?: unknown };
    if (typeof id !== "string" || id.length > 64) throw new Error("Bad request");
    return { id, search: studioSearch(search) };
  })
  .handler(async ({ data }) => {
    await guard({ studioSession: ["read"] });
    return editClassPageData(data.id, data.search);
  });
