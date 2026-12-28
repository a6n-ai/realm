import type { SegmentSummary } from "@relay/sdk";
import type { RelayCampaignPatch, RelayClient, RelayMemberInput } from "../client";

type Member = RelayMemberInput & { id: string };
// Shared, so two fakes over one test database never hand out the same id.
let n = 0;

/** Relay's list and draft calls in memory, with the refusals TiffinGrab relies on. Anything else throws when called. */
export function fakeRelay() {
  const id = (prefix: string) => `${prefix}_${(n += 1)}`;
  const lists = new Map<string, SegmentSummary & { rows: Member[] }>();
  const campaigns = new Map<string, { name: string } & RelayCampaignPatch>();
  const blocked = new Set<string>();
  const phones = new Map<string, string>();
  const inUse = new Set<string>();

  const own = (listId: string) => {
    const list = lists.get(listId);
    if (!list) throw new Error("not found");
    return list;
  };
  const view = ({ rows, ...l }: SegmentSummary & { rows: Member[] }): SegmentSummary => ({ ...l, members: rows.length });
  const put = (listId: string, rows: RelayMemberInput[]) => {
    const list = own(listId);
    const total = { added: 0, existing: 0, suppressed: 0, conflicts: 0 };
    for (const row of rows) {
      if (row.email && !row.phone && blocked.has(row.email)) total.suppressed += 1;
      else if (row.phone && row.email && phones.has(row.phone) && phones.get(row.phone) !== row.email) total.conflicts += 1;
      else if (list.rows.some((m) => (row.email ? m.email === row.email : m.phone === row.phone))) total.existing += 1;
      else {
        if (row.phone && row.email) phones.set(row.phone, row.email);
        list.rows.push({ ...row, id: id("clm") });
        total.added += 1;
      }
    }
    return total;
  };

  const client: Partial<RelayClient> = {
    listSegments: async () => [...lists.values()].map(view),
    getSegment: async (listId) => view(own(listId)),
    createSegment: async (input) => {
      const list = { id: id("lst"), appId: "app", name: input.name, consentSource: input.consentSource, consentNote: input.consentNote ?? null, members: 0, createdAt: Date.now(), rows: [] };
      lists.set(list.id, list);
      return view(list);
    },
    updateSegment: async (listId, patch) => Object.assign(own(listId), patch),
    deleteSegment: async (listId) => {
      own(listId);
      if (inUse.has(listId)) throw new Error("segment in use");
      lists.delete(listId);
    },
    listMembers: async (listId, _cursor, q) => ({
      rows: own(listId)
        .rows.filter((m) => !q || m.email === q || m.phone === q)
        .map((m) => ({ id: m.id, email: m.email ?? null, phone: m.phone ?? null, firstName: m.firstName ?? null, lastName: m.lastName ?? null })),
      nextCursor: null,
    }),
    importMembers: async (listId, rows) => put(listId, rows),
    replaceMembers: async (listId, rows) => {
      const total = put(listId, rows);
      const list = own(listId);
      const keep = new Set(rows.map((r) => r.email));
      const before = list.rows.length;
      list.rows = list.rows.filter((m) => keep.has(m.email));
      return { ...total, removed: before - list.rows.length };
    },
    createCampaign: async ({ name }) => {
      const campaign = id("cmp");
      campaigns.set(campaign, { name });
      return { id: campaign };
    },
    updateCampaign: async (campaignId, patch) => Object.assign(campaigns.get(campaignId)!, patch) as never,
  };
  return {
    client: client as RelayClient,
    lists,
    campaigns,
    blocked,
    inUse,
    emails: (listId: string) => own(listId).rows.map((m) => m.email).sort(),
  };
}
