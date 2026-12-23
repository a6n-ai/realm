import { createServerFn } from "@tanstack/react-start";
import { listSearch } from "@/lib/list-search";
import { walletCoinRatePageData, walletLedgerPageData, walletPayoutsPageData } from "@/lib/wallet/wallet.page-data";
import { guard } from "./guarded";

// Every handler below asks for wallet:read first: the Next layout of /dashboard/wallet did, before each page.

/** The area's gate: the layout route runs it before any child loader. */
export const checkWalletAccess = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ wallet: ["read"] });
  return null;
});

export const loadWalletPayouts = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ wallet: ["read"] });
  return walletPayoutsPageData();
});

export const loadWalletCoinRate = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ wallet: ["read"] });
  return walletCoinRatePageData();
});

export const loadWalletLedger = createServerFn({ method: "GET" })
  .validator(listSearch())
  .handler(async ({ data }) => {
    await guard({ wallet: ["read"] });
    return walletLedgerPageData(data);
  });
