import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NotFoundError, ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import {
  createLeadSource,
  createLeadSubsource,
  deleteLeadSource,
  deleteLeadSubsource,
  listActiveLeadSources,
  loadLeadSourceAliases,
  loadSourceOptionsD1,
  readLeadSource,
  updateLeadSource,
} from "../lead-sources.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;

beforeAll(async () => {
  h = await openD1();
});

afterAll(async () => {
  await h.close();
});

describe("lead-sources.service.d1", () => {
  it("creates, updates, soft-deletes sources/subsources, and triggers invalidate callback", async () => {
    let invalidations = 0;
    const fx = { actorId: null, invalidate: async () => { invalidations += 1; } };

    const meta = await createLeadSource(h.db, { key: "meta_ads", label: "Meta Ads", isInbound: true }, fx);
    const retired = await createLeadSource(h.db, { key: "flyer", label: "Paper Flyer", isInbound: false }, fx);
    const fb = await createLeadSubsource(h.db, { sourceId: meta.id, key: "fb_feed", label: "Facebook Feed" }, fx);
    const oldSub = await createLeadSubsource(h.db, { sourceId: meta.id, key: "old_ad", label: "Old Ad" }, fx);

    await updateLeadSource(h.db, meta.id, { label: "Meta Campaigns" }, fx);
    await deleteLeadSource(h.db, retired.id, fx);
    await deleteLeadSubsource(h.db, oldSub.id, fx);

    expect(invalidations).toBe(7);
    expect((await readLeadSource(h.db, retired.id)).active).toBe(false);

    const active = await listActiveLeadSources(h.db);
    expect(active).toEqual([{ key: "meta_ads", label: "Meta Campaigns", subs: [{ key: "fb_feed", label: "Facebook Feed" }] }]);

    const aliases = await loadLeadSourceAliases(h.db);
    expect(aliases.sourceByAlias.get("meta campaigns")).toBe("meta_ads");
    expect(aliases.sourceByAlias.get("paper flyer")).toBe("flyer");
    expect(aliases.subByParentAndAlias.get("meta_ads")?.get("facebook feed")).toBe(fb.key);

    const opts = await loadSourceOptionsD1(h.db);
    expect(opts.sources.map((s) => s.value).sort()).toEqual(["flyer", "meta_ads"]);
    expect(opts.subsources.filter((s) => s.parent === "meta_ads").length).toBe(2);

    await expect(readLeadSource(h.db, "lsr_missing")).rejects.toThrow(NotFoundError);
    await expect(createLeadSubsource(h.db, { sourceId: "lsr_missing", key: "k", label: "K" })).rejects.toThrow(ValidationError);
  });
});
