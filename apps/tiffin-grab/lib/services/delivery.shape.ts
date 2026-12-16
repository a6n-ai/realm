type Id = { publicId?: string | null };
type ZoneIn = Id & { name: string; radiusKm: number | null; postalPrefixes: string[]; slotWindow: string | null; active: boolean; types: Id[] };
type TypeIn = Id & { key: string; label: string; active: boolean };
type FullTypeIn = TypeIn & { description?: string | null; requiresAddress: boolean; requiresSchedule: boolean; minSubtotal: unknown; discountPct: unknown; sortOrder: number };

export function shapeZonesPage<O>(zones: ZoneIn[], types: TypeIn[], origin: O) {
  return {
    // Read on the server: the TanStack build inlines no NEXT_PUBLIC_* into the browser.
    mapStyleUrl: "/api/map/style",
    origin,
    zones: zones.map((z) => ({
      publicId: z.publicId!,
      name: z.name,
      radiusKm: z.radiusKm,
      postalPrefixes: z.postalPrefixes,
      slotWindow: z.slotWindow,
      active: z.active,
      typePublicIds: z.types.map((t) => t.publicId!),
    })),
    types: types.map((t) => ({ publicId: t.publicId!, key: t.key, label: t.label, active: t.active })),
  };
}

export function shapeTypesPage<T extends FullTypeIn>(types: T[]) {
  return {
    types: types.map((t) => ({
      publicId: t.publicId!,
      key: t.key,
      label: t.label,
      description: t.description ?? null,
      requiresAddress: t.requiresAddress,
      requiresSchedule: t.requiresSchedule,
      minSubtotal: t.minSubtotal as T["minSubtotal"],
      discountPct: t.discountPct as T["discountPct"],
      sortOrder: t.sortOrder,
      active: t.active,
    })),
  };
}
