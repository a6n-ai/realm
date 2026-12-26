import type { CrmDb } from "../../db/client";
import { integrationsStore } from "./store";

const KEY = "cardNeedsApproval";

/** Whether staff approve an order already paid by card. Off to start: only cash on delivery waits for them. */
export async function cardNeedsApproval(db: CrmDb, org: string): Promise<boolean> {
  return (await integrationsStore(db, org).get())[KEY] === true;
}

export async function setCardNeedsApproval(db: CrmDb, org: string, enabled: boolean): Promise<void> {
  const store = integrationsStore(db, org);
  await store.set({ ...(await store.get()), [KEY]: enabled });
}
