export type EmbedGrants = {
  campaign?: ("read" | "write" | "send")[];
  template?: ("read" | "write")[];
  log?: "read"[];
};

/** Each Relay grant is a TiffinGrab notification verb the caller holds, so a token is never wider than the caller. */
export function grantsFor(notification: readonly string[]): EmbedGrants | null {
  const held = new Set(notification);
  const campaign = (["read", "write", "send"] as const).filter((v) => held.has(v));
  const template = held.has("write") ? (["read", "write"] as const) : [];
  const log = held.has("read") ? (["read"] as const) : [];
  const grants: EmbedGrants = {};
  if (campaign.length) grants.campaign = [...campaign];
  if (template.length) grants.template = [...template];
  if (log.length) grants.log = [...log];
  return Object.keys(grants).length ? grants : null;
}
