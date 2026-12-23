import { parseFilterState } from "@foundry/design-system";
import { parseSort } from "@foundry/design-system/list-sort";
import type { ClassFormValues } from "@/app/(dashboard)/dashboard/classes/class-form";
import { getDefaultPrices } from "@/lib/services/app-settings.service";
import { studioSessionsService } from "@/lib/services/studio-sessions.service";
import { can } from "@/lib/studio/can";
import { CLASS_FACETS, CLASS_SORT_COLUMNS, SESSION_FACETS, SESSION_SORT_COLUMNS } from "@/lib/studio/list-spec";
import type { StudioSearch } from "@/lib/studio/search";
import { sessionRows } from "@/lib/studio/session-rows";
import { notFound } from "@/lib/web/navigation";

export async function classesPageData(sp: StudioSearch) {
  const [canCreate, canWrite] = await Promise.all([can({ studioSession: ["create"] }), can({ studioSession: ["update"] })]);
  const sort = parseSort(sp, CLASS_SORT_COLUMNS, { column: "title", dir: "asc" });
  const { condition, page } = parseFilterState(CLASS_FACETS, sp);
  const result = await studioSessionsService.queryClasses(condition, page, sort);
  const rows = result.items.map((row) => ({
    publicId: row.publicId,
    title: row.title,
    category: row.category,
    timeLabel: row.scheduleLine ?? "",
    capacity: row.capacity,
    published: row.published,
    sessionCount: row.sessionCount,
  }));
  return { canCreate, canWrite, rows, total: result.total, page: page.page, size: page.size, sort, spec: CLASS_FACETS };
}

export async function newClassPageData() {
  return { defaultPrices: await getDefaultPrices() };
}

export async function editClassPageData(id: string, sp: StudioSearch) {
  const [row, timeZone, defaultPrices, canWrite, canCreate] = await Promise.all([
    studioSessionsService.read(id).catch(() => null),
    studioSessionsService.timezone(),
    getDefaultPrices(),
    can({ studioSession: ["update"] }),
    can({ studioSession: ["create"] }),
  ]);
  if (!row || row.archived) notFound();
  const sort = parseSort(sp, SESSION_SORT_COLUMNS, { column: "occursOn", dir: "desc" });
  const { condition, page } = parseFilterState(SESSION_FACETS, sp);
  const result = await studioSessionsService.querySessions(condition, page, sort, { classPublicId: row.publicId, timeZone });
  const values: ClassFormValues = {
    title: row.title,
    category: row.category,
    description: row.summary,
    capacity: row.capacity,
    location: row.location ?? "",
    attendanceMode: row.attendanceMode,
    published: row.published,
    photos: row.photos ?? [],
    included: row.included ?? "",
    scheduleLine: row.scheduleLine ?? "",
    groupSize: row.groupSize ?? "",
    ageMin: row.ageMin?.toString() ?? "",
    ageMax: row.ageMax?.toString() ?? "",
    ageWaiver: row.ageWaiver,
    color: row.color,
    bookingType: row.bookingType,
    pricing: row.pricing,
    prices: row.prices ?? {},
    pattern: row.pattern ?? null,
  };
  return {
    publicId: row.publicId,
    title: row.title,
    published: row.published,
    canWrite,
    canCreate,
    defaultPrices,
    values,
    sessions: { rows: sessionRows(result.items, timeZone), total: result.total, page: page.page, size: page.size, sort, spec: SESSION_FACETS },
  };
}
