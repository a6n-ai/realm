import { sharedCache } from "../cache";

// The public dish list joins every dish to its recipe lines (about 33k rows read a call), and staff change it rarely.
// The per-isolate copy is capped at 60 s; staff writes evict the shared one (src/lib/guarded.fns.ts).
const dishes = sharedCache("public-dishes", 600_000, 0, true);

export const cachedForOrg = <T>(org: string, load: () => Promise<T>): Promise<T> => dishes.getOrSet(org, load);

export const evictPublicCatalogue = (): Promise<void> => dishes.evictAll();
