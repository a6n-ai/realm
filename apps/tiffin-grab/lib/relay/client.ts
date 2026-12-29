import type { EmailValue } from "@foundry/editor/protocol";
import type { Campaign, CampaignPatch, CampaignStats, SegmentSummary } from "@relay/sdk";
import { cfEnv, type CfEnv } from "@/lib/runtime/cf-env";

// Shapes copied by hand from relay-v2 (src/rpc/relay-rpc.ts, src/core/send-input.ts, src/do/templates.ts).
// Keep in step with Relay; do not import Relay code.
export type RelayStream = "transactional" | "tracked" | "marketing";
export type RelayStatus = "queued" | "sent" | "failed" | "suppressed";

export type RelaySendInput = {
  stream: RelayStream;
  /** Omitted: Relay uses the app's default sender for the stream, with its name and reply-to. */
  from?: string;
  /** ≤100 chars. */
  fromName?: string;
  replyTo?: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  event?: string;
  idempotencyKey?: string;
  /** ≤3 files, each ≤5 MB decoded. */
  attachments?: { filename: string; contentType: string; content: string }[];
};
export type RelaySendResult = { messageId: string; status: RelayStatus; duplicate: boolean };

export type RelayTemplateOverride = {
  event: string | null;
  locale: string;
  subject: string;
  intro: string | null;
  enabled: boolean;
};

export type RelayMessageByKey = {
  key: string;
  messageId: string;
  status: RelayStatus;
  sentAt: number | null;
  deliveredAt: number | null;
  bouncedAt: number | null;
  complainedAt: number | null;
  opens: number;
  clicks: number;
  error: string | null;
};

export type RelayBlockReason = "unsubscribe" | "bounce" | "complaint" | "manual";
export type RelayBlockSource = "link" | "one-click" | "admin" | "ses";

export type RelayBlock = {
  email: string;
  reason: RelayBlockReason;
  /** null: every stream. */
  stream: RelayStream | null;
  source: RelayBlockSource | null;
  campaignRef: string | null;
  campaignName: string | null;
  createdAt: number;
};

export type RelayBlockQuery = {
  reasons?: RelayBlockReason[];
  streams?: (RelayStream | "all")[];
  sources?: RelayBlockSource[];
  from?: number;
  to?: number;
  search?: string;
  sort?: "time" | "address" | "stream" | "reason";
  dir?: "asc" | "desc";
  offset?: number;
  /** ≤500. */
  limit?: number;
};

export type RelayBlockSummary = Record<"total" | "last30" | "thisMonth", Record<RelayBlockReason, number>>;

export type RelayBlockImportRow = {
  email: string;
  reason: RelayBlockReason;
  stream: RelayStream | null;
  source?: RelayBlockSource | null;
  campaignRef?: string | null;
  campaignName?: string | null;
  createdAt: number;
};

export type RelaySuppressionStatus = {
  email: string;
  stream: string | null;
  reason: RelayBlockReason;
  brandOptOut: boolean;
};

export type RelayListInput = { name: string; consentSource: SegmentSummary["consentSource"]; consentNote?: string };
/** An email, a phone or both. One bad row makes Relay refuse the whole call. */
export type RelayMemberInput = { email?: string; phone?: string; firstName?: string; lastName?: string; consentAt?: number };
export type RelayMember = {
  id: string;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
};
/** `conflicts` counts people left out because their phone belongs to someone else. */
export type RelayImportResult = { added: number; existing: number; suppressed: number; conflicts: number };

/** Every method takes the app's key bound: callers never pass apiKey. */
export interface RelayClient {
  send(input: RelaySendInput): Promise<RelaySendResult>;
  templateOverrides(): Promise<RelayTemplateOverride[]>;
  messagesByKeys(keys: string[]): Promise<RelayMessageByKey[]>;
  /** ≤100 addresses, several rows per address; `from` adds that brand's opt-outs. */
  suppressionStatus(emails: string[], from?: string): Promise<RelaySuppressionStatus[]>;
  listSuppressions(query: RelayBlockQuery): Promise<{ rows: RelayBlock[]; total: number }>;
  suppressionSummary(): Promise<RelayBlockSummary>;
  /** Relay refuses unsubscribe and complaint: only the person reverses those. */
  removeSuppression(input: { email: string; reason: RelayBlockReason }): Promise<{ removed: true }>;
  resubscribe(input: { email: string; from: string }): Promise<{ removed: boolean }>;
  /** ≤500 rows. `rejected` holds the indexes of rows Relay would not take. */
  importSuppressions(rows: RelayBlockImportRow[]): Promise<{ accepted: number; rejected: number[] }>;
  suppress(input: { email: string; reason: "unsubscribe" | "manual"; stream: "marketing" | null }): Promise<{ created: boolean }>;
  /** True when Relay holds an opt-out, bounce or complaint for this address on this stream; `from` scopes brand opt-outs. */
  isSuppressed(email: string, stream: "marketing", from?: string): Promise<boolean>;
  /** Relay's MessageView, not copied: no caller reads it yet. */
  getMessage(id: string): Promise<unknown>;
  /** One page of the app's campaigns, newest first; `nextCursor` is null on the last page. */
  listCampaigns(cursor?: string, filter?: RelayCampaignFilter): Promise<{ rows: RelayCampaignRow[]; nextCursor: string | null }>;
  listSegments(): Promise<SegmentSummary[]>;
  getSegment(id: string): Promise<SegmentSummary>;
  createSegment(input: RelayListInput): Promise<SegmentSummary>;
  updateSegment(id: string, patch: Partial<RelayListInput>): Promise<unknown>;
  /** Relay refuses a list that a scheduled, sending or paused campaign uses. */
  deleteSegment(id: string): Promise<void>;
  /** Pages of 50, newest first; `q` finds an email, a phone or a name. */
  listMembers(id: string, cursor?: string, q?: string): Promise<{ rows: RelayMember[]; nextCursor: string | null }>;
  /** ≤1,000 rows. */
  importMembers(id: string, rows: RelayMemberInput[]): Promise<RelayImportResult>;
  /** ≤10,000 rows. Everyone not in `rows` leaves the list. */
  replaceMembers(id: string, rows: RelayMemberInput[]): Promise<RelayImportResult & { removed: number }>;
  getCampaign(id: string): Promise<RelayCampaign>;
  campaignStats(id: string): Promise<RelayCampaignStats>;
  /** A draft with a name; the rest goes in through updateCampaign. */
  createCampaign(input: { name: string }): Promise<{ id: string }>;
  /** Drafts only: Relay refuses a campaign that is scheduled or sent. */
  updateCampaign(id: string, patch: RelayCampaignPatch): Promise<RelayCampaign>;
  /** The app's verified senders, its marketing default first. */
  campaignSenders(): Promise<string[]>;
  /** What the footer Relay adds will say. */
  campaignFooter(): Promise<RelayCampaignFooter>;
  /** The campaign's email for the editor. An older HTML draft comes as blocks, with `imported` set. */
  openCampaignEditor(id: string): Promise<RelayCampaignDesign & { campaign: RelayCampaign }>;
  /** `rev` is the copy the edit started from: Relay refuses an older one. "conversion" keeps the email from before a switch. */
  saveCampaignDraft(id: string, input: { rev: number; value: EmailValue; keep?: "conversion" }): Promise<{ rev: number }>;
  undoCampaignConversion(id: string, rev: number): Promise<{ rev: number; value: EmailValue }>;
  checkCampaign(id: string): Promise<{ checks: { id: string; text: string; blocking: boolean }[] }>;
  /** Sends the saved email to one address, as a test. */
  testCampaign(id: string, to: string): Promise<{ status: RelayStatus }>;
  /** `event` is set on a template Relay uses for one kind of automatic email. */
  listTemplates(): Promise<{ rows: { id: string; name: string; subject: string; event: string | null }[] }>;
  templateEmail(id: string): Promise<EmailValue>;
  /** PNG, JPEG, GIF or WebP, ≤5 MB. The address is public. */
  uploadImage(bytes: ArrayBuffer): Promise<{ url: string }>;
  /** `at` is epoch ms, within the next year. */
  scheduleCampaign(id: string, at: number): Promise<{ runSeq: number }>;
  pauseCampaign(id: string): Promise<unknown>;
  resumeCampaign(id: string): Promise<unknown>;
  cancelCampaign(id: string): Promise<unknown>;
}

export type RelayCampaignFilter = { q?: string; status?: RelayCampaignStatus };
export type RelayCampaignStatus = "draft" | "scheduled" | "sending" | "paused" | "sent" | "cancelled";
// What the screens in @relay/ui take, so a field Relay adds reaches them without a copy here.
export type RelayCampaignFooter = { address: string | null; names: Record<string, string> };
export type RelayCampaign = Campaign;
export type RelayCampaignStats = CampaignStats;
export type RelayCampaignPatch = CampaignPatch;
export type RelayCampaignDesign = { value: EmailValue; rev: number; canUndo: boolean; imported: boolean };
export type RelayCampaignRow = {
  id: string;
  name: string;
  status: RelayCampaignStatus;
  recipients: number;
  scheduledAt: number | null;
  createdAt: number;
  updatedAt: number;
};

let testClient: RelayClient | null = null;
export function setRelayClientForTests(client: RelayClient | null): void {
  testClient = client;
}

// Off Workers (next dev, tests) there is no Cloudflare context, so there is no binding.
function bindings(): Partial<CfEnv> {
  try {
    return cfEnv();
  } catch {
    return {};
  }
}

/** HealthGrab is its own Relay app with its own key; every other caller is TiffinGrab. */
export function relayRpc(brand: "tiffin" | "health" = "tiffin"): RelayClient {
  if (testClient) return testClient;
  const env = bindings();
  const rpc = env.RELAY;
  if (!rpc) throw new Error("relay binding missing");
  const apiKey = (brand === "health" ? env.RELAY_API_KEY_HEALTH : env.RELAY_API_KEY) ?? "";
  const call = <T>(method: string, ...args: unknown[]) => rpc[method]!(apiKey, ...args) as Promise<T>;
  return {
    send: (input) => call("send", input),
    templateOverrides: () => call("templateOverrides"),
    messagesByKeys: (keys) => call("messagesByKeys", keys),
    suppressionStatus: (emails, from) => call("suppressionStatus", emails, from),
    listSuppressions: (query) => call("listSuppressions", query),
    suppressionSummary: () => call("suppressionSummary"),
    removeSuppression: (input) => call("removeSuppression", input),
    resubscribe: (input) => call("resubscribe", input),
    importSuppressions: (rows) => call("importSuppressions", rows),
    suppress: (input) => call("suppress", input),
    isSuppressed: (email, stream, from) => call("isSuppressed", email, stream, from),
    getMessage: (id) => call("getMessage", id),
    listCampaigns: (cursor, filter) => call("listCampaigns", cursor, filter),
    listSegments: () => call("listSegments"),
    getSegment: (id) => call("getSegment", id),
    createSegment: (input) => call("createSegment", input),
    updateSegment: (id, patch) => call("updateSegment", id, patch),
    deleteSegment: (id) => call("deleteSegment", id),
    listMembers: (id, cursor, q) => call("listMembers", id, cursor, q),
    importMembers: (id, rows) => call("importMembers", id, rows),
    replaceMembers: (id, rows) => call("replaceMembers", id, rows),
    campaignSenders: () => call("campaignSenders"),
    campaignFooter: () => call("campaignFooter"),
    getCampaign: (id) => call("getCampaign", id),
    campaignStats: (id) => call("campaignStats", id),
    createCampaign: (input) => call("createCampaign", input),
    updateCampaign: (id, patch) => call("updateCampaign", id, patch),
    openCampaignEditor: (id) => call("openCampaignEditor", id),
    saveCampaignDraft: (id, input) => call("saveCampaignDraft", id, input),
    undoCampaignConversion: (id, rev) => call("undoCampaignConversion", id, rev),
    checkCampaign: (id) => call("checkCampaign", id),
    testCampaign: (id, to) => call("testCampaign", id, to),
    listTemplates: () => call("listTemplates"),
    templateEmail: (id) => call("templateEmail", id),
    uploadImage: (bytes) => call("uploadImage", bytes),
    scheduleCampaign: (id, at) => call("scheduleCampaign", id, at),
    pauseCampaign: (id) => call("pauseCampaign", id),
    resumeCampaign: (id) => call("resumeCampaign", id),
    cancelCampaign: (id) => call("cancelCampaign", id),
  };
}
