import { z } from "zod";

/**
 * Stop minutes. Operational knowledge: downtown parking and stairs cost time, and a route planned without them runs
 * late.
 */
export const optimoRouteDurationSchema = z.object({
  base: z.number().int().min(1).max(120).default(1),
  /** Cities that are slow to park in, lowercased. */
  slowCities: z.array(z.string()).default(["toronto"]),
  slowCity: z.number().int().min(1).max(120).default(2),
  upstairs: z.number().int().min(1).max(120).default(5),
  slowCityUpstairs: z.number().int().min(1).max(120).default(7),
  /** Minutes added per tiffin beyond one per person: a trip carrying several days is more to hand over. */
  perExtraTiffin: z.number().int().min(0).max(30).default(1),
});
export type OptimoRouteDuration = z.infer<typeof optimoRouteDurationSchema>;

export const DEFAULT_DURATION: OptimoRouteDuration = optimoRouteDurationSchema.parse({});

export const optimoRouteConfigSchema = z.object({
  installed: z.boolean().default(false),
  /**
   * Send the tiffin count as load1. OFF until the owner confirms the (shared) OptimoRoute
   * account has load/capacity enabled — an unexpected load field could change routing.
   */
  sendLoad: z.boolean().default(false),
  duration: optimoRouteDurationSchema.default(DEFAULT_DURATION),
  /**
   * Optional display code per driverSerial; labels fall back to driverName. Not derived from the name: it is hand-typed
   * and can be renamed.
   */
  driverCodes: z.record(z.string(), z.string()).default({}),
  /**
   * Local (app timezone) hours the get_events poller runs. Outside them nothing is polled,
   * so the DB and OptimoRoute stay quiet overnight. "HH:MM", start < end.
   */
  eventsWindow: z
    .object({ start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) })
    .default({ start: "07:00", end: "23:00" }),
});
