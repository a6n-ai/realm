import {
  createWalletService,
  commitRedemption,
  lockAndQuoteRedemption,
  reserveRedemption,
  reverseAward,
  reverseRedemption,
  settleReservation,
  unexpired,
  type WalletDeps,
  type WalletTx as PackageWalletTx,
} from "@foundry/wallet";

// D1 entry point mirroring lib/wallet/wallet.service.ts by re-exporting from lib/wallet/wallet.d1.ts
// so no wallet logic is duplicated across files.
export {
  COIN_HOLD_TTL_MS,
  activeRate,
  adjustCoins,
  awardOrderCoins,
  balance,
  balance as balanceInTx,
  capRedemption,
  coinBalanceAtLeast,
  coinSpendAssert,
  coinSpendSql,
  coinsUnderCap,
  commitCoinRedemption,
  creditCoins,
  earnSpendTotals,
  grantCreditStmts,
  grantedUserIds,
  ledgerPage,
  moneyValue,
  quoteCoinRedemption,
  quoteCoinRedemption as lockAndQuoteCoinRedemption,
  recollectLapsedCoins,
  reserveCoinRedemption,
  reverseCoinAward,
  reverseCoinAwardStmt,
  reverseCoinRedemption,
  reverseCoinRedemptionStmts,
  settleCoinReservation,
  type AwardConfig,
  type AwardableOrder,
  type BusinessEvent,
  type Spend,
  type Stmt,
  type WalletTxRow,
} from "./wallet.d1";

import type { BusinessEvent as WalletBusinessEvent } from "./wallet.d1";
export type WalletTx = PackageWalletTx<WalletBusinessEvent>;


